import sql from '../lib/sql.js';
import { config } from '../config.js';
import { planOf } from '../config/plans.js';
import { criarCacheLimitado } from '../lib/cacheLimitado.js';
import { textoDoCv } from './emailIa.js';
import { curriculoEmPdf, nomeDoAnexo } from './cvPdf.js';
import { estiloDoUsuario } from './cvEstilo.js';
import { chaveDoEstilo } from './cvEstiloLogic.js';
import { lerVersao } from './cvVersoesLogic.js';
import { SISTEMA_VAGA, mensagemParaVaga, cvNestaVaga, NOME_SOB_MEDIDA } from './cvSobMedidaLogic.js';

// =========================
// Currículo sob medida para cada vaga (plano "Automático + IA", 08/12/2026)
// =========================
// Nas N vagas compatíveis do dia (`cvPorVaga` no plano), a IA adapta o currículo da
// pessoa ao anúncio e o PDF vai no lugar do original. Regra em cvSobMedidaLogic.js.
// NUNCA derruba um envio: qualquer falha manda a versão por tipo ou o PDF do perfil.

const MODELO = process.env.CV_AI_MODEL || 'gpt-5.4-mini';
const TEMPO_MAXIMO_MS = 90_000;
const prontos = criarCacheLimitado(8 * 1024 * 1024); // pessoa:vaga:cv:estilo -> PDF
// O texto que a IA escreveu, separado do PDF: trocar a aparência não chama a IA de novo.
const textos = criarCacheLimitado(4 * 1024 * 1024); // pessoa:vaga:cv -> JSON
const contagem = { dia: '', chamadas: 0, falhas: 0, tokens: 0 };
const MAX_GERAL_DIA = Number(process.env.CV_VAGA_MAX_DIA) || 1500;

function hoje() { return new Date().toISOString().slice(0, 10); }

export function limiteCvPorVaga(user) {
    const ativo = !user?.PlanExpiresAt || new Date(user.PlanExpiresAt).getTime() > Date.now();
    if (!ativo || !config.ai?.providers?.openai?.configured) return 0;
    return planOf(user?.Plan).cvPorVaga || 0;
}

async function usadasHoje(userId) {
    const [r] = await sql`select count(*)::int as n from "Applications" where "UserId" = ${userId} and "CvVersaoNome" = ${NOME_SOB_MEDIDA} and "SentAt"::date = current_date`;
    return r.n;
}

async function chamarIa(mensagem) {
    const { apiKey, baseUrl } = config.ai.providers.openai;
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), TEMPO_MAXIMO_MS);
    try {
        const r = await fetch(baseUrl, {
            method: 'POST', signal: controle.signal,
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: MODELO,
                messages: [{ role: 'system', content: SISTEMA_VAGA }, { role: 'user', content: mensagem }],
                response_format: { type: 'json_object' }, reasoning_effort: 'low', max_completion_tokens: 8000,
            }),
        });
        const data = await r.json().catch(() => null);
        if (!r.ok) throw new Error(`OpenAI ${r.status}: ${String(data?.error?.message || '').slice(0, 160)}`);
        contagem.tokens += Number(data?.usage?.total_tokens) || 0;
        return { conteudo: data?.choices?.[0]?.message?.content || '', usage: data?.usage || null };
    } finally {
        clearTimeout(timer);
    }
}

/**
 * O currículo desta vaga, pronto para anexar, ou null. Mesmo formato de
 * `versaoParaEnvio` ({ buffer, filename, versaoId, area, nome }), mais o `curriculo`.
 */
export async function curriculoParaVaga({ user, profile, job, lang, matchScore = 0 }) {
    try {
        const limite = limiteCvPorVaga(user);
        if (!limite || !profile?.CvPath || !job) return null;
        if (!cvNestaVaga({ limite, usadasHoje: await usadasHoje(user.Id), matchScore })) return null;
        const chave = `${user.Id}:${job.Id}:${profile.CvPath}:${lang}`;
        const area = job.Area || 'other';
        const estilo = estiloDoUsuario(user);
        const chavePdf = `${chave}:${estilo ? chaveDoEstilo(estilo) : 'padrao'}`;
        let buffer = prontos.ler(chavePdf);
        const guardado = textos.ler(chave);
        let curriculo = guardado ? JSON.parse(guardado.toString()) : null;
        if (!buffer && curriculo) {
            buffer = await curriculoEmPdf(curriculo, { lang, estilo });
            prontos.guardar(chavePdf, buffer);
        }
        if (!buffer) {
            if (contagem.dia !== hoje()) Object.assign(contagem, { dia: hoje(), chamadas: 0, falhas: 0, tokens: 0 });
            if (contagem.chamadas >= MAX_GERAL_DIA) return null;
            contagem.chamadas += 1;
            const texto = await textoDoCv(profile.CvPath);
            if (texto.length < 200) return null;
            const { conteudo } = await chamarIa(mensagemParaVaga(texto, job, { area, lang }));
            const lido = lerVersao(conteudo, texto);
            if (!lido?.curriculo) { contagem.falhas += 1; return null; }
            curriculo = lido.curriculo;
            textos.guardar(chave, Buffer.from(JSON.stringify(curriculo)));
            buffer = await curriculoEmPdf(curriculo, { lang, estilo });
            prontos.guardar(chavePdf, buffer);
        }
        return { buffer, filename: nomeDoAnexo(curriculo?.nome || user.Name), versaoId: null, area, nome: NOME_SOB_MEDIDA, curriculo };
    } catch (e) {
        contagem.falhas += 1;
        console.warn(`cv-sob-medida: segue o currículo de sempre (${e.message})`);
        return null;
    }
}

export function estatisticasCvSobMedida() {
    return { ...contagem };
}
