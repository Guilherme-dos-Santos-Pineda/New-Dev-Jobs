import { Router } from 'express';
import multer from 'multer';
import sql from '../lib/sql.js';
import { requireAuth } from '../middleware/auth.js';
import { planOf } from '../config/plans.js';
import { uploadCv, removeCv } from '../lib/cvStorage.js';
import { pdfTemTexto } from '../services/pdfText.js';
import { invalidateMatches } from '../services/jobsQuery.js';
import { esquecerVagasPorLink } from '../services/vagasPorLink.js';
import { esquecerSugestoes } from '../services/ampliarPerfil.js';
import { planUsage } from '../services/usage.js';
import { perfisDisponivel, extraGuardado } from '../services/perfis.js';
import { perfilEfetivo, dadosProprios, limparNome, cotaValida, maxPerfis } from '../services/perfisLogic.js';
import { camposDoPerfil, publicProfile } from './profile.js';

// =========================
// /api/perfis: segundo perfil (plano pago, 08/12/2026)
// =========================
// Mesmo formato de /api/profile (GET, PUT e POST /cv devolvem { profile }), para a
// tela de perfil servir aos dois sem código novo. Regra em services/perfisLogic.js.

const router = Router();

const pdfFilter = (_req, file, cb) => (file.mimetype === 'application/pdf' ? cb(null, true) : cb(new Error('Apenas arquivos PDF são aceitos')));
const uploadCvMem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: pdfFilter });

async function principalDe(userId) {
    const [p] = await sql`select * from "Profiles" where "UserId" = ${userId}`;
    return p || null;
}

/** O extra desta pessoa com este id, ou null. */
async function extraDe(userId, id) {
    const extra = await extraGuardado(userId);
    return extra && String(extra.Id) === String(id) ? extra : null;
}

function esquecer(userId) {
    invalidateMatches(userId);
    esquecerVagasPorLink(userId);
    esquecerSugestoes(userId);
}

// GET /api/perfis: o seletor (nomes, cota) e se a pessoa pode ter o segundo.
router.get('/', requireAuth, async (req, res) => {
    const disponivel = await perfisDisponivel();
    const plano = planOf(req.user.Plan);
    const principal = await principalDe(req.user.Id);
    const extra = disponivel ? await extraGuardado(req.user.Id) : null;
    const { dailyLimit } = await planUsage(req.user.Id, req.user.Plan);
    res.json({
        disponivel,
        // Grátis: 1. Pago: 2. Plano vencido com extra guardado: a tela mostra e não usa.
        max: disponivel ? maxPerfis(plano) : 1,
        limiteDoDia: dailyLimit,
        principal: { nome: principal?.Nome || null, perfil: publicProfile(principal) },
        extra: extra ? {
            id: String(extra.Id), nome: extra.Nome, cota: extra.Cota,
            ativo: maxPerfis(plano) >= 2,
            perfil: publicProfile(perfilEfetivo(principal, extra)),
        } : null,
    });
});

// POST /api/perfis { nome } — cria o segundo perfil (só plano pago, um só).
router.post('/', requireAuth, async (req, res) => {
    if (!(await perfisDisponivel())) return res.status(503).json({ error: 'Ainda não disponível.' });
    if (maxPerfis(planOf(req.user.Plan)) < 2) return res.status(402).json({ error: 'O segundo perfil faz parte do plano Automático + IA.', upgrade: true });
    if (await extraGuardado(req.user.Id)) return res.status(409).json({ error: 'Você já tem dois perfis.' });
    const nome = limparNome(req.body?.nome) || 'Segundo perfil';
    const { dailyLimit } = await planUsage(req.user.Id, req.user.Plan);
    const [criado] = await sql`
        insert into "PerfisExtras" ("UserId", "Nome", "Cota", "Dados")
        values (${req.user.Id}, ${nome}, ${cotaValida(Math.floor(dailyLimit / 2), dailyLimit)}, ${sql.json({ Region: 'br' })})
        returning "Id"`;
    res.status(201).json({ id: String(criado.Id) });
});

// PUT /api/perfis/principal { nome } — nome do perfil de sempre no seletor.
router.put('/principal', requireAuth, async (req, res) => {
    const nome = limparNome(req.body?.nome) || null;
    await sql`update "Profiles" set "Nome" = ${nome} where "UserId" = ${req.user.Id}`;
    res.json({ nome });
});

// GET /api/perfis/:id — mesmo formato de GET /api/profile.
router.get('/:id', requireAuth, async (req, res) => {
    const extra = await extraDe(req.user.Id, req.params.id);
    if (!extra) return res.status(404).json({ error: 'Perfil não encontrado.' });
    res.json({ profile: publicProfile(perfilEfetivo(await principalDe(req.user.Id), extra)) });
});

// PUT /api/perfis/:id — os filtros (mesmo corpo de PUT /api/profile), o nome e a cota.
// Só os campos próprios entram (CAMPOS_PROPRIOS): contato e bloqueios são do principal.
router.put('/:id', requireAuth, async (req, res) => {
    const extra = await extraDe(req.user.Id, req.params.id);
    if (!extra) return res.status(404).json({ error: 'Perfil não encontrado.' });
    const b = req.body || {};
    const { dailyLimit } = await planUsage(req.user.Id, req.user.Plan);
    const nome = b.nome !== undefined ? (limparNome(b.nome) || extra.Nome) : extra.Nome;
    const cota = b.cota !== undefined ? cotaValida(b.cota, dailyLimit) : extra.Cota;
    // Só nome e cota (o controle da divisão do dia) não mexem nos filtros.
    const soNomeECota = Object.keys(b).every((k) => k === 'nome' || k === 'cota');
    const dados = soNomeECota ? extra.Dados : {
        ...dadosProprios(camposDoPerfil(b)),
        // O currículo não vem no corpo: fica o que já estava.
        CvPath: extra.Dados?.CvPath ?? null, CvName: extra.Dados?.CvName ?? null,
    };
    await sql`
        update "PerfisExtras" set "Nome" = ${nome}, "Cota" = ${cota}, "Dados" = ${sql.json(dados)}, "UpdatedAt" = now()
        where "Id" = ${extra.Id} and "UserId" = ${req.user.Id}`;
    esquecer(req.user.Id);
    const atualizado = await extraDe(req.user.Id, req.params.id);
    res.json({ profile: publicProfile(perfilEfetivo(await principalDe(req.user.Id), atualizado)), nome, cota });
});

// POST /api/perfis/:id/cv (multipart, campo "cv") — o currículo deste perfil.
router.post('/:id/cv', requireAuth, (req, res) => {
    uploadCvMem.single('cv')(req, res, async (err) => {
        if (err) return res.status(400).json({ error: err.message });
        if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
        try {
            const extra = await extraDe(req.user.Id, req.params.id);
            if (!extra) return res.status(404).json({ error: 'Perfil não encontrado.' });
            const key = await uploadCv(req.user.Id, req.file);
            const dados = { ...(extra.Dados || {}), CvPath: key, CvName: req.file.originalname };
            await sql`update "PerfisExtras" set "Dados" = ${sql.json(dados)}, "UpdatedAt" = now() where "Id" = ${extra.Id}`;
            const anterior = extra.Dados?.CvPath;
            if (anterior && anterior !== key) await removeCv(anterior);
            esquecer(req.user.Id);
            res.json({ profile: publicProfile(perfilEfetivo(await principalDe(req.user.Id), { ...extra, Dados: dados })), semTexto: !(await pdfTemTexto(req.file.buffer)) });
        } catch (e) {
            console.error('Erro no upload do CV do segundo perfil:', e.message);
            res.status(500).json({ error: 'Erro ao salvar o currículo' });
        }
    });
});

// DELETE /api/perfis/:id — apaga o segundo perfil. O principal nunca sai por aqui.
// Os envios já feitos ficam em Enviadas; os da fila deste perfil saem da fila. O PDF
// fica no Storage, como no perfil principal (a Política declara a retenção).
router.delete('/:id', requireAuth, async (req, res) => {
    const extra = await extraDe(req.user.Id, req.params.id);
    if (!extra) return res.status(404).json({ error: 'Perfil não encontrado.' });
    await sql.begin(async (tx) => {
        await tx`delete from "SendQueue" where "UserId" = ${req.user.Id} and "PerfilId" = ${extra.Id} and "Status" = 'queued'`;
        await tx`delete from "PerfisExtras" where "Id" = ${extra.Id} and "UserId" = ${req.user.Id}`;
    });
    esquecer(req.user.Id);
    res.json({ ok: true });
});

export default router;
