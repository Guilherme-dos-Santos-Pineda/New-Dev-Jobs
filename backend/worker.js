import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import sql from './lib/sql.js';
import { getBoss, drenando, POLL_S, SEND_QUEUE, SEND_DLQ, SCRAPER_DISCOVERY, SCRAPER_MONITORING } from './lib/boss.js';
import { applyToJob, ApplyError } from './services/sender.js';
import { runDiscovery, runMonitoring } from './services/scraper.js';
import { garantirRoboDoPlano } from './services/roboDoPlano.js';
import { garantirRoboDasVagas } from './services/vagasAnunciadas.js';
import { tickVagasGithub } from './services/vagasGithub.js';
import { planOf } from './config/plans.js';
import { countSentToday } from './services/usage.js';
import { limiteComBonus } from './services/indicacaoLogic.js';
import { tickCampaigns } from './services/campaigns.js';
import { apifyExhaustedUntil, apifyPoolState } from './services/apifyPool.js';
import { runMaintenance } from './services/maintenance.js';
import { tickAutoEnvio } from './services/autoEnvio.js';
import { tickRobosPessoais } from './services/roboPessoal.js';
import { tickNotificacoes } from './services/push.js';

// =========================
// Worker de envio (processo separado: `npm run worker`)
// =========================
// Consome a fila pg-boss "send-application", chama applyToJob (Gmail API) e
// espelha o resultado em "SendQueue" para a UI. Retry/backoff por conta do
// pg-boss; o que esgota as tentativas cai na DLQ e é marcado como falha.

// Processa um envio. batchSize 1 → o array tem exatamente um job.
async function handleSend([job]) {
    const { userId, queueId, jobId } = job.data;

    const [row] = await sql`select "Status", "PerfilId" from "SendQueue" where "Id" = ${queueId}`;
    if (!row || row.Status !== 'queued') return; // lote cancelado/substituído ou já processado

    // Teto diário do plano (envios reais de hoje)
    const [user] = await sql`select "Plan", "BonusEnviosAte" from "Users" where "Id" = ${userId}`;
    const limit = limiteComBonus(planOf(user?.Plan).dailyLimit, user?.BonusEnviosAte);
    const count = await countSentToday(userId);
    if (count >= limit) {
        await sql`update "SendQueue" set "Status" = 'skipped', "Error" = 'limite do dia atingido: a contagem zera às 21h, horário de Brasília', "SentAt" = now() where "Id" = ${queueId}`;
        console.log(`⏸  limite diário (${limit}) atingido para user ${userId} — job ${jobId} pulado`);
        return;
    }

    try {
        // De qual perfil é o envio (segundo perfil, perfis.js): vem da linha da fila.
        const r = await applyToJob(userId, jobId, null, { perfilId: row.PerfilId ? String(row.PerfilId) : null });
        await sql`update "SendQueue" set "Status" = ${r.skipped ? 'skipped' : 'sent'}, "SentAt" = now() where "Id" = ${queueId}`;
        console.log(r.skipped ? `↦ pulado (${r.motivo || 'já enviado antes'}): user ${userId} job ${jobId}` : `✉️  enviado: user ${userId} job ${jobId}`);
    } catch (e) {
        if (e instanceof ApplyError) {
            // Erro de negócio definitivo (vaga sem email, vaga removida…): marca falha, não retenta.
            await sql`update "SendQueue" set "Status" = 'failed', "Error" = ${(e.message || 'erro').slice(0, 200)}, "SentAt" = now() where "Id" = ${queueId}`;
            // 403 é da conta (Gmail, perfil, currículo), não da vaga: o resto do lote
            // falharia igual, um a cada 1 ou 2 minutos, com a tela dizendo "enviando".
            if (e.status === 403) {
                await sql`update "SendQueue" set "Status" = 'failed', "Error" = ${(e.message || 'erro').slice(0, 200)}, "SentAt" = now() where "UserId" = ${userId} and "Status" = 'queued'`;
            }
            console.warn(`✖ falha definitiva: user ${userId} job ${jobId}: ${e.message}`);
            return;
        }
        // Erro transitório (rede / Gmail 429/5xx): relança para o pg-boss tentar de novo com backoff.
        console.warn(`↻ falha transitória: user ${userId} job ${jobId}: ${e.message} — retry`);
        throw e;
    }
}

// Dead-letter: envios que esgotaram o retry → marca falha no espelho.
async function handleDlq([job]) {
    const { userId, queueId, jobId } = job.data;
    await sql`
        update "SendQueue"
        set "Status" = 'failed', "Error" = coalesce("Error", 'falha após várias tentativas'), "SentAt" = now()
        where "Id" = ${queueId} and "Status" = 'queued'`;
    console.error(`✖ dead-letter: user ${userId} job ${jobId} (esgotou as tentativas)`);
}

// Executa um run do scraper (disparado pelo admin). Marca ScraperRuns running→done/failed.
function makeScraperHandler(fn, label) {
    return async ([job]) => {
        const { runId, params } = job.data || {};
        console.log(`🕷️  scraper ${label} iniciando (run ${runId})…`);
        if (runId) await sql`update "ScraperRuns" set "Status" = 'running', "StartedAt" = now() where "Id" = ${runId}`;
        try {
            const stats = await fn({ ...(params || {}), runId });
            if (runId) await sql`update "ScraperRuns" set "Status" = 'done', "Stats" = ${sql.json(stats)}, "FinishedAt" = now() where "Id" = ${runId}`;
            console.log(`✅ scraper ${label} concluído (run ${runId}):`, JSON.stringify(stats));
        } catch (e) {
            if (runId) await sql`update "ScraperRuns" set "Status" = 'failed', "Error" = ${(e.message || 'erro').slice(0, 300)}, "FinishedAt" = now() where "Id" = ${runId}`;
            console.error(`❌ scraper ${label} falhou (run ${runId}):`, e.message);
        }
    };
}

// =========================
// Agendador (robôs): a cada 60s reivindica os ScraperSchedules vencidos de forma
// ATÔMICA (o update já marca o próximo disparo → seguro com múltiplos workers) e
// enfileira o run. A fila do scraper é batchSize 1, então rodam um de cada vez.
// =========================
// Teto de robôs reivindicados POR TICK (tick = 60s). Sem isso, um período de
// indisponibilidade faz todos os robôs vencerem juntos e o primeiro boot dispara
// todos de uma vez — foi o caso real de 305 robôs vencidos após o sistema ficar
// fora do ar, o que torraria o crédito Apify em minutos.
// O `for update skip locked` mantém a reivindicação atômica entre workers.
const SCHEDULER_MAX_PER_TICK = Number(process.env.SCHEDULER_MAX_PER_TICK) || 3;

// =========================
// Teto DIÁRIO de execuções
// =========================
// O teto por tick evita a manada instantânea, mas não espalha o crédito ao
// longo do mês, e essa era a falha real: 305 robôs diários pedem ~9.150
// execuções por mês, e as 4 contas Apify entregam ~490. Medido em produção: em
// 11/09 rodaram 309 execuções, todas ok; em 12/09 rodaram 311, das quais 181
// passaram e 129 falharam por falta de crédito; de 13/09 em diante, tudo falha.
//
// Resultado para o usuário: 1.786 vagas entram em dois dias e depois 28 dias
// sem nada. Quem se cadastra no dia 20 configura tudo e não recebe vaga
// nenhuma, que é a pior hora possível para não haver estoque.
//
// Com teto diário o total do mês é o MESMO, só que distribuído: ~16 execuções
// por dia, ~58 vagas por dia, todo dia. O agendador já pega os robôs mais
// antigos primeiro (`order by "NextRunAt" asc`), então os 305 rodam em rodízio
// em vez de competir.
// 18 desde 08/11/2026: eram 16 com 15 em uso, e o robô das vagas anunciadas é o 16º.
const SCHEDULER_MAX_PER_DAY = Number(process.env.SCHEDULER_MAX_PER_DAY) || 18;

// Quantos robôs ainda cabem neste tick. Pura de propósito, para ter teste.
export function vagasNesteTick({ usadosHoje, tetoDiario, tetoPorTick }) {
    const restaHoje = Math.max(0, tetoDiario - usadosHoje);
    return Math.min(tetoPorTick, restaHoje);
}

// Último dia em que avisamos que o orçamento do dia acabou (evita repetir a
// cada 60s, que foi como as falhas de crédito enterraram o log).
let ultimoAvisoOrcamento = '';

// Última vez que avisamos sobre a falta de crédito. Sem isto, o aviso repetiria
// a cada tick (60s) e afogaria o log — que foi como o problema real ficou
// escondido: milhares de linhas de falha por dia enterrando tudo o mais.
let ultimoAvisoSemCredito = 0;
const INTERVALO_AVISO_MS = 60 * 60 * 1000; // 1 hora

async function runDueSchedules(boss) {
    // Sem nenhuma conta Apify com crédito, TODO run falha ~3s depois de ser
    // enfileirado. Reivindicar os robôs mesmo assim seria pior que inútil: o
    // update já avança o "NextRunAt", então os agendamentos são consumidos à toa,
    // e cada tick ainda grava em "ScraperRuns" e na fila do pg-boss. Perguntamos
    // ANTES de reivindicar, para os robôs continuarem vencidos e dispararem de
    // verdade assim que o crédito voltar.
    const semCreditoAte = apifyExhaustedUntil();
    if (semCreditoAte) {
        const agora = Date.now();
        if (agora - ultimoAvisoSemCredito >= INTERVALO_AVISO_MS) {
            ultimoAvisoSemCredito = agora;
            // Chave recusada também marca a conta como parada: dizer "sem crédito" escondeu
            // por 14 horas que a Apify tinha trocado as chaves (12/11/2026).
            const chaves = apifyPoolState().accounts.filter((a) => /chave inválida/.test(a.lastError || '')).map((a) => a.label);
            console.log(chaves.length
                ? `⏸️  agendador pausado: chave da Apify recusada (${chaves.join(', ')}). Gere chaves novas na Apify e troque no .env.`
                : `⏸️  agendador pausado: Apify sem crédito até ${new Date(semCreditoAte).toISOString()}`);
        }
        return 0;
    }

    // Conta o que já rodou hoje ANTES de reivindicar: o update avança o
    // "NextRunAt", então reivindicar além do orçamento consumiria o agendamento
    // sem executar nada de útil.
    const [{ usados }] = await sql`
        select count(*)::int usados from "ScraperRuns"
        where "CreatedAt" >= date_trunc('day', now())
          -- O robô de cada pagante (roboPessoal.js) tem conta e limite próprios: não come o teto dos gerais.
          and coalesce("Params"->>'pagante', '') = ''
          -- O leitor do GitHub (vagasGithub.js) não usa a Apify: não conta no teto.
          and coalesce("Params"->>'fonte', '') <> 'github'`;
    const cabem = vagasNesteTick({
        usadosHoje: usados,
        tetoDiario: SCHEDULER_MAX_PER_DAY,
        tetoPorTick: SCHEDULER_MAX_PER_TICK,
    });
    if (cabem <= 0) {
        const hoje = new Date().toISOString().slice(0, 10);
        if (ultimoAvisoOrcamento !== hoje) {
            ultimoAvisoOrcamento = hoje;
            console.log(`⏸️  agendador pausado: orçamento do dia gasto (${usados}/${SCHEDULER_MAX_PER_DAY})`);
        }
        return 0;
    }

    // Robô de teste com prazo (Params.ate): passou da data, desliga sozinho.
    await sql`update "ScraperSchedules" set "Active" = false, "UpdatedAt" = now()
        where "Active" = true and "Params"->>'ate' is not null and ("Params"->>'ate')::timestamptz < now()`;

    const due = await sql`
        update "ScraperSchedules"
        set "LastRunAt" = now(),
            "NextRunAt" = now() + interval '1 minute' * "IntervalMinutes",
            "UpdatedAt" = now()
        where "Id" in (
            select "Id" from "ScraperSchedules"
            where "Active" = true and ("NextRunAt" is null or "NextRunAt" <= now())
            order by "NextRunAt" asc nulls first
            limit ${cabem}
            for update skip locked
        )
        returning *`;
    for (const sch of due) {
        const params = sch.Params || {};
        const [run] = await sql`
            insert into "ScraperRuns" ("Type", "Status", "Params")
            values (${sch.Type}, 'queued', ${sql.json({ ...params, scheduleId: Number(sch.Id), scheduleName: sch.Name })})
            returning "Id"`;
        const queue = sch.Type === 'discovery' ? SCRAPER_DISCOVERY : SCRAPER_MONITORING;
        await boss.send(queue, { runId: Number(run.Id), params }, { retryLimit: 0, expireInSeconds: 1800 });
        console.log(`⏰ robô "${sch.Name}" (${sch.Type}) → run ${run.Id} enfileirado`);
    }
    return due.length;
}

// Pagamento único: rebaixa pro Free quem passou da validade (PlanExpiresAt).
// Só toca em quem tem validade vencida — assinaturas (PlanExpiresAt null) ficam intactas.
async function revertExpiredPlans() {
    const rows = await sql`
        update "Users" set "Plan" = 'free', "PlanExpiresAt" = null
        where "Plan" <> 'free' and "PlanExpiresAt" is not null and "PlanExpiresAt" < now()
        returning "Id"`;
    if (rows.length) console.log(`⤓ ${rows.length} plano(s) expirado(s) → Free`);
    return rows.length;
}

// Manutenção (classificar vagas defasadas + podar o rastro do scraper) roda num
// intervalo PRÓPRIO, bem mais longo que o tick de 60s do agendador: é trabalho de
// fundo que divide 954 MB de RAM e o pool do Postgres com quem está usando a app.
// A cada 10 min o backlog some em poucas horas sem competir com ninguém.
const MAINTENANCE_EVERY_MS = Number(process.env.MAINTENANCE_EVERY_MS) || 10 * 60 * 1000;

function startScheduler(boss) {
    const tick = () => {
        runDueSchedules(boss).catch((e) => console.error('scheduler tick falhou:', e.message));
        revertExpiredPlans().catch((e) => console.error('revertExpiredPlans falhou:', e.message));
        tickCampaigns().catch((e) => console.error('tickCampaigns falhou:', e.message));
        tickAutoEnvio().catch((e) => console.error('tickAutoEnvio falhou:', e.message));
        tickRobosPessoais().catch((e) => console.error('tickRobosPessoais falhou:', e.message));
        tickVagasGithub().catch((e) => console.error('tickVagasGithub falhou:', e.message));
        tickNotificacoes().catch((e) => console.error('tickNotificacoes falhou:', e.message));
    };
    tick(); // dispara uma vez no boot (pega os vencidos enquanto o worker esteve fora)
    const agendador = setInterval(tick, 60000);

    // No boot espera 30s: subir a API e varrer a tabela de vagas ao mesmo tempo é
    // pedir para o primeiro acesso depois do deploy ficar lento.
    const primeira = setTimeout(() => runMaintenance().catch(() => {}), 30_000);
    const manutencao = setInterval(() => runMaintenance().catch(() => {}), MAINTENANCE_EVERY_MS);

    return () => { clearInterval(agendador); clearTimeout(primeira); clearInterval(manutencao); };
}

// =========================
// Inicialização
// =========================
// Roda em dois modos:
//   • EMBUTIDO na API (`server.js` chama startWorker() quando RUN_WORKER=true) —
//     é o modo de produção no plano gratuito: 1 processo só em vez de 2 serviços.
//   • STANDALONE (`npm run worker`) — dev, ou produção com processos separados
//     quando houver volume para justificar.
// Em ambos os casos os handlers são os mesmos; muda só quem controla o shutdown.
export async function startWorker({ standalone = false } = {}) {
    const boss = await getBoss();
    if (!boss) {
        const msg = 'DATABASE_URL ausente — o worker não pode iniciar.';
        if (standalone) { console.error(msg); process.exit(1); }
        // Embutido: a API segue servindo HTTP mesmo sem fila (degrada, não derruba).
        console.error(`${msg} A API continua no ar, mas envios/robôs ficam parados.`);
        return null;
    }

    let workerDeEnvio = null;
    workerDeEnvio = await boss.work(SEND_QUEUE, { batchSize: 1, pollingIntervalSeconds: POLL_S.envio }, drenando(handleSend, () => boss.notifyWorker(workerDeEnvio)));
    await boss.work(SEND_DLQ, { batchSize: 1, pollingIntervalSeconds: POLL_S.dlq }, handleDlq);
    // Scraper: 1 run por vez (sem concorrência) para não duplicar custo Apify.
    await boss.work(SCRAPER_DISCOVERY, { batchSize: 1, pollingIntervalSeconds: POLL_S.scraper }, makeScraperHandler(runDiscovery, 'discovery'));
    await boss.work(SCRAPER_MONITORING, { batchSize: 1, pollingIntervalSeconds: POLL_S.scraper }, makeScraperHandler(runMonitoring, 'monitoring'));

    // Agendador dos robôs (ScraperSchedules)
    await garantirRoboDoPlano().catch((e) => console.error('robô do plano não criado:', e.message));
    await garantirRoboDasVagas().catch((e) => console.error('robô das vagas anunciadas não criado:', e.message));
    const pararTimers = startScheduler(boss);
    console.log(`🤖 worker ativo (${standalone ? 'standalone' : 'embutido na API'}): envios${DEV_LABEL()} + scraper (discovery/monitoring) + agendador + manutenção`);

    const stop = async () => {
        pararTimers();
        try { await boss.stop({ graceful: true, timeout: 30000 }); } catch {}
    };

    // Standalone controla o próprio ciclo de vida. Embutido, quem encerra é o
    // server.js (para o HTTP drenar antes) — por isso não registramos sinais aqui.
    if (standalone) {
        const shutdown = async (sig) => {
            console.log(`\n${sig} recebido — encerrando worker…`);
            await stop();
            process.exit(0);
        };
        process.on('SIGINT', () => shutdown('SIGINT'));
        process.on('SIGTERM', () => shutdown('SIGTERM'));
    }

    return stop;
}

function DEV_LABEL() {
    const ms = Number(process.env.SEND_INTERVAL_MS) || 0;
    return ms ? `, espaçamento dev ${ms}ms` : ', espaçamento 60–120s';
}

// Só auto-executa quando chamado direto (`node backend/worker.js`), nunca quando
// importado pelo server.js — senão o worker subiria duas vezes.
const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
    startWorker({ standalone: true }).catch((e) => {
        console.error('worker falhou ao iniciar:', e);
        process.exit(1);
    });
}
