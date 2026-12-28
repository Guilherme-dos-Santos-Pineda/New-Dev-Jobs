import { Router } from 'express';
import sql from '../lib/sql.js';
import { config } from '../config.js';
import { getCvBuffer } from '../lib/cvStorage.js';
import { pdfToText } from '../services/pdfText.js';
import { planUsage } from '../services/usage.js';
import { MIN_TEXTO_CV } from '../services/analiseCvLogic.js';
import { responderMcp, resumoDasVagas, semEmail } from '../services/mcpLogic.js';
import { requireAuth } from '../middleware/auth.js';
import { SEGREDO_INTERNO, contarUso, criarChave, cancelarChave, minhaChave, estaNoTeste } from '../services/apiChave.js';
import { criarContador, TETO_MCP } from '../services/apiChaveLogic.js';
import { registrarAlerta } from '../services/seguranca.js';

// =========================
// POST /api/mcp: servidor MCP (06/12/2026; teste com convidados desde 28/12/2026)
// =========================
// Entra só com a chave pessoal (`Authorization: Bearer ndj_...`, services/apiChave.js).
// As ferramentas chamam as rotas do próprio app em 127.0.0.1 com a mesma chave:
// assim cota, feed, recrutador, bloqueios e limites são exatamente os da tela.
// De fora a chave só vale aqui: nas rotas do app ela exige o segredo interno.
// Para desligar: `node backend/scripts/chave-api.mjs --revogar`.

const router = Router();

function chamarApp(req) {
    return async (method, path, body) => {
        const r = await fetch(`http://127.0.0.1:${config.port}${path}`, {
            method,
            headers: {
                authorization: req.headers.authorization,
                'x-ndj-interno': SEGREDO_INTERNO,
                'content-type': 'application/json',
                'x-forwarded-for': req.ip || '',
            },
            body: body ? JSON.stringify(body) : undefined,
        });
        const dados = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(dados.error || `Falhou (${r.status}).`);
        return dados;
    };
}

const texto = (v, max) => (v == null || v === '' ? undefined : String(v).slice(0, max));

async function executar(req, nome, a) {
    const app = chamarApp(req);
    const user = req.user;
    const minhas = [user.Email, user.GoogleEmail];

    if (nome === 'minhas_vagas') {
        const r = await app('GET', '/api/jobs/matches');
        return semEmail(resumoDasVagas(r.matches, { busca: a.busca, ordem: a.ordem, limite: a.limite }), minhas);
    }
    if (nome === 'ver_vaga') {
        const { job } = await app('GET', `/api/jobs/${encodeURIComponent(Number(a.id) || 0)}`);
        return semEmail(job, minhas);
    }
    if (nome === 'vagas_por_link') {
        const q = new URLSearchParams();
        if (a.busca) q.set('q', String(a.busca).slice(0, 80));
        if ([1, 7, 30].includes(Number(a.dias))) q.set('dias', String(a.dias));
        const r = await app('GET', `/api/jobs/links?${q}`);
        const n = Math.min(50, Math.max(1, Number(a.limite) || 20));
        return semEmail({ total: r.total ?? (r.vagas || []).length, vagas: (r.vagas || []).slice(0, n) }, minhas);
    }
    if (nome === 'colar_link') {
        return semEmail(await app('POST', '/api/jobs/colar', { url: String(a.url || '') }), minhas);
    }
    if (nome === 'meu_curriculo') {
        const [p] = await sql`select * from "Profiles" where "UserId" = ${user.Id}`;
        if (!p?.CvPath) throw new Error('Não há currículo anexado no perfil. Anexe em Meu perfil no app.');
        const textoCv = (await pdfToText(await getCvBuffer(p.CvPath))).trim();
        if (textoCv.length < MIN_TEXTO_CV) throw new Error('O PDF do perfil não tem texto (as letras viraram imagem). Peça ao usuário para exportar o original com "Salvar como PDF" e anexar de novo em Meu perfil.');
        return {
            nome: user.Name,
            procura: { areas: p.Areas, niveis: p.Levels, modalidades: p.Modalities, habilidades: p.Skills, regiao: p.Region },
            curriculo: textoCv.slice(0, 20000),
        };
    }
    if (nome === 'previa_email') {
        const r = await app('POST', '/api/applications/preview', { jobId: Number(a.vaga_id), subject: texto(a.assunto, 200), body: texto(a.corpo, 10000) });
        return semEmail(r.preview, minhas);
    }
    if (nome === 'enviar_curriculo') {
        if (a.confirmar !== true) throw new Error('Não enviei: mostre a prévia ao usuário e chame de novo com confirmar=true depois que ele aprovar.');
        let subject = texto(a.assunto, 200);
        let body = texto(a.corpo, 10000);
        // A rota aceita assunto e texto JUNTOS: o que faltar vem da prévia do modelo.
        if ((subject && !body) || (!subject && body)) {
            const { preview } = await app('POST', '/api/applications/preview', { jobId: Number(a.vaga_id) });
            subject ??= preview.subject;
            body ??= preview.text;
        }
        const r = await app('POST', '/api/applications', { jobId: Number(a.vaga_id), subject, body, curriculo: a.curriculo || undefined });
        const x = r.application || {};
        return { enviado: true, vaga: x.title, empresa: x.company, para: x.to, assunto: x.subject, curriculo: x.cvVersao || 'o do perfil', em: x.sentAt };
    }
    if (nome === 'enviadas') {
        const q = a.busca ? `?q=${encodeURIComponent(String(a.busca).slice(0, 80))}` : '';
        const r = await app('GET', `/api/applications${q}`);
        return {
            total: r.total,
            enviadas: (r.applications || r.items || []).map((x) => ({
                id: x.id, vaga: x.title, empresa: x.company, para: x.to, como: x.status === 'sent' ? 'pelo Gmail' : 'você mesmo',
                em: x.sentAt, curriculo: x.cvVersao || 'o do perfil', email_voltou: x.emailVoltou || undefined,
            })),
        };
    }
    if (nome === 'minha_cota') {
        const u = await planUsage(user.Id, user.Plan);
        return { limite_do_dia: u.dailyLimit, enviados_hoje: u.usedToday, restam: u.remainingToday, zera: 'às 21h de Brasília' };
    }
    throw new Error(`Ferramenta desconhecida: ${nome}`);
}

const cabeNoTeto = criarContador();
// Um alerta por conta a cada janela: em laço, encheria Admin › Segurança e o log.
const cabeAlerta = criarContador({ janelaMs: TETO_MCP.janelaMs, naJanela: 1, noDia: 20 });

/** Conta e executa. O teto é por CHAMADA de ferramenta: um lote não fura o limite. */
async function comTeto(req, nome, args) {
    if (!cabeNoTeto(req.user.Id)) {
        if (cabeAlerta(req.user.Id)) registrarAlerta('uso demais no MCP', { userId: req.user.Id, email: req.user.Email, rota: nome });
        throw new Error('Muitas chamadas seguidas. Espere alguns minutos e tente de novo.');
    }
    const r = await executar(req, nome, args);
    contarUso(req.user.Id, { envio: r?.enviado === true }).catch((e) => console.warn('uso do MCP:', e.message));
    return r;
}

router.post('/', async (req, res) => {
    if (!req.user || !req.viaApi) return res.status(401).json({ error: 'Use a chave pessoal no cabeçalho Authorization: Bearer ndj_...' });
    const lote = Array.isArray(req.body) ? req.body : [req.body];
    if (lote.length > TETO_MCP.porLote) return res.status(400).json({ error: `Mande até ${TETO_MCP.porLote} mensagens por vez.` });
    const respostas = [];
    for (const msg of lote) {
        const r = await responderMcp(msg, (nome, args) => comTeto(req, nome, args));
        if (r) respostas.push(r);
    }
    if (!respostas.length) return res.status(202).end();
    res.json(Array.isArray(req.body) ? respostas : respostas[0]);
});

// ---------- A chave da pessoa (tela Conectar minha IA) ----------
// Só com o login do app: a chave não cria nem cancela chave (rotaAceitaChave).
async function doTeste(req, res, next) {
    if (await estaNoTeste(req.user)) return next();
    return res.status(403).json({ error: 'O MCP está em teste fechado. Peça para entrar na comunidade do WhatsApp.' });
}
const falhou = (res, e) => { console.error('chave do MCP:', e.message); res.status(500).json({ error: 'Não deu certo agora. Tente de novo.' }); };

router.get('/chave', requireAuth, doTeste, async (req, res) => {
    try { res.json({ chave: await minhaChave(req.user) }); } catch (e) { falhou(res, e); }
});
router.post('/chave', requireAuth, doTeste, async (req, res) => {
    try { res.status(201).set('Cache-Control', 'no-store').json({ texto: await criarChave(req.user), chave: await minhaChave(req.user) }); } catch (e) { falhou(res, e); }
});
// Cancelar vale mesmo para quem já saiu do teste.
router.delete('/chave', requireAuth, async (req, res) => {
    try { await cancelarChave(req.user.Id, req.user.Email); res.json({ chave: null }); } catch (e) { falhou(res, e); }
});

// Sem fluxo SSE do servidor nem sessão: o cliente usa só POST.
router.get('/', (_req, res) => res.status(405).set('Allow', 'POST').end());
router.delete('/', (_req, res) => res.status(405).set('Allow', 'POST').end());

export default router;
