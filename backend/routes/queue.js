import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { assertCanSend } from '../services/sender.js';
import { getMatches } from '../services/jobsQuery.js';
import { enqueue, getStatus, stop } from '../services/sendQueue.js';
import { planOf, avisoDoLimite } from '../config/plans.js';
import { planUsage } from '../services/usage.js';
import { MATCH_MINIMO } from '../services/autoEnvio.js';

const router = Router();

// Envio automático só dispara em vagas com match razoável (evita mandar pra vaga
// pouco relacionada). Seleção manual ignora este corte (o usuário decide).
const MIN_AUTO_MATCH = MATCH_MINIMO;

const queueSchema = z.object({
    mode: z.enum(['auto', 'manual']).optional(),
    jobIds: z.array(z.coerce.number().int().positive()).max(500).optional(),
    // Segundo perfil (perfis.js): o botão grande de Vagas manda pelo perfil aberto.
    perfilId: z.coerce.number().int().positive().nullable().optional(),
});

// POST /api/queue  { mode: 'auto'|'manual', jobIds?: number[] }
router.post('/', requireAuth, validate(queueSchema), async (req, res) => {
    const mode = req.body?.mode === 'manual' ? 'manual' : 'auto';

    // Plano free: somente automático
    if (mode === 'manual' && !planOf(req.user.Plan).allowManual) {
        return res.status(402).json({ error: 'O modo de seleção manual está disponível nos planos pagos.', upgrade: true });
    }

    const perfilId = req.body?.perfilId ? String(req.body.perfilId) : null;

    // Pré-requisitos de envio (Google, perfil, CV)
    try { await assertCanSend(req.user.Id, perfilId); }
    catch (e) { return res.status(e.status || 403).json({ error: e.message }); }

    const matches = await getMatches(req.user.Id, perfilId);
    // IDs do porsager (bigint) voltam como string; comparar como string evita o mismatch
    const matchIds = new Set(matches.map((m) => String(m.id)));

    let jobIds;
    if (mode === 'manual') {
        const requested = Array.isArray(req.body?.jobIds) ? req.body.jobIds : [];
        jobIds = requested.map(String).filter((id) => matchIds.has(id));
        if (!jobIds.length) return res.status(400).json({ error: 'Selecione ao menos uma vaga válida' });
    } else {
        // Recentes primeiro (faixas de semana/mês), depois compatibilidade: é a
        // mesma ordem da tela inicial. Só por compatibilidade, o automático
        // mandava currículo para vaga de 135 dias atrás, provavelmente fechada.
        const faixa = (d) => { const dias = (Date.now() - new Date(d)) / 86400000; return dias <= 7 ? 0 : dias <= 30 ? 1 : 2; };
        jobIds = matches.filter((m) => m.matchScore >= MIN_AUTO_MATCH)
            .sort((a, b) => faixa(a.createdAt) - faixa(b.createdAt) || b.matchScore - a.matchScore)
            .map((m) => m.id);
        if (!jobIds.length) return res.status(400).json({ error: `Nenhuma vaga com match ≥ ${MIN_AUTO_MATCH}% para envio automático. Ajuste sua área/skills no perfil ou use a seleção manual.` });
    }

    // Teto diário do plano: considera o que já foi enviado hoje
    const usage = await planUsage(req.user.Id, req.user.Plan);
    if (usage.remainingToday <= 0) {
        return res.status(429).json({ error: avisoDoLimite(usage.dailyLimit) });
    }
    jobIds = jobIds.slice(0, usage.remainingToday);

    const status = await enqueue(req.user.Id, perfilId ? jobIds.map((id) => ({ id, perfilId })) : jobIds);
    res.status(201).json({ mode, queued: jobIds.length, status });
});

// GET /api/queue
router.get('/', requireAuth, async (req, res) => res.json({ status: await getStatus(req.user.Id) }));

// POST /api/queue/stop
router.post('/stop', requireAuth, async (req, res) => res.json({ status: await stop(req.user.Id) }));

export default router;
