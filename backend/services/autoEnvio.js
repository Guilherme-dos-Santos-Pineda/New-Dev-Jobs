import sql from '../lib/sql.js';
import { avisar } from './push.js';
import { avisoEnvio } from './pushLogic.js';
import { planOf } from '../config/plans.js';
import { planUsage } from './usage.js';
import { getMatches } from './jobsQuery.js';
import { enqueue } from './sendQueue.js';
import { assertCanSend } from './sender.js';
import { extraAtivo } from './perfis.js';
import { dividirCota, juntarLotes } from './perfisLogic.js';

// =========================
// Envio automático (plano pago)
// =========================
// Único caminho em que currículo sai sem clique, por isso é estreito: só quem
// ligou, só vaga que passa nos filtros do perfil, e dentro do limite do dia.
//
// Sem piso de compatibilidade (decisão do dono, 07/11/2026): com 50% de corte a
// pessoa típica não tinha NENHUMA vaga na semana (23 de 40), e quem paga para não
// entrar todo dia não recebia nada. Com mais vagas na base, o piso pode voltar.
//
// A semana vem primeiro, pelo melhor match; quando ela acaba, o dia se completa
// com as do mês e depois com as mais antigas, as mais novas antes. Até 10/11/2026
// era só a semana: com 4 pagantes, um deles tinha 5 vagas na semana e 308 no
// perfil, e quem paga para não entrar todo dia não pode ficar sem envio (decisão
// do dono). O preço é mandar para vaga que pode já ter fechado.

/** Corte do botão "enviar para as melhores" em Vagas. O envio das 9h não usa. */
export const MATCH_MINIMO = 50;
const DIAS_DA_SEMANA = 7;
const DIAS_DO_MES = 30;
const HORA_UTC = 12; // 9h em Brasília
const DIA_MS = 86400000;

const faixa = (m, agora) => {
    const dias = (agora - new Date(m.createdAt).getTime()) / DIA_MS;
    return dias <= DIAS_DA_SEMANA ? 0 : dias <= DIAS_DO_MES ? 1 : 2;
};

/**
 * Os ids que saem hoje: a semana pelo melhor match, depois o mês e o resto, as
 * mais novas antes.
 *
 * `diasRestantes` (dias até o plano vencer) liga o RITMO: a vaga da semana sai
 * toda no dia, mas o estoque antigo é dividido pelos dias que faltam. Medido em
 * 11/11/2026: entram ~1 a 2 vagas novas por dia no perfil de um pagante, e o
 * envio de até 50 por dia acabava o estoque em 4 a 9 dias. DESLIGADO no envio
 * das 9h: o dono prefere os 50 por dia e mais vaga na base (ver enviarDoDia).
 */
export function escolherVagas(matches, restam, agora = Date.now(), { diasRestantes } = {}) {
    const ordenadas = [...matches]
        .sort((a, b) => faixa(a, agora) - faixa(b, agora)
            || (faixa(a, agora) === 0 ? b.matchScore - a.matchScore : 0)
            || new Date(b.createdAt) - new Date(a.createdAt));
    let hoje = Math.max(0, restam);
    if (diasRestantes) {
        const daSemana = ordenadas.filter((m) => faixa(m, agora) === 0).length;
        const antigas = ordenadas.length - daSemana;
        hoje = Math.min(hoje, daSemana + Math.ceil(antigas / Math.max(1, diasRestantes)));
    }
    return ordenadas.slice(0, hoje).map((m) => m.id);
}

/** Dias até o plano vencer (no mínimo 1). Plano sem validade conta como 30. */
export function diasAteVencer(expira, agora = Date.now()) {
    if (!expira) return 30;
    return Math.max(1, Math.ceil((new Date(expira).getTime() - agora) / DIA_MS));
}

export const horaDeEnviar = (agora = Date.now()) => new Date(agora).getUTCHours() >= HORA_UTC;

/** Quando sai o próximo envio de quem está com o automático ligado. */
export function proximoEnvio(ultimo, agora = Date.now()) {
    const hoje = new Date(agora).toISOString().slice(0, 10);
    const ultimoDia = ultimo ? new Date(ultimo).toISOString().slice(0, 10) : '';
    const horaDeHoje = Date.parse(`${hoje}T${HORA_UTC}:00:00Z`);
    return Math.max(ultimoDia >= hoje ? horaDeHoje + DIA_MS : horaDeHoje, agora);
}

async function enviarDoDia(usuario) {
    // enqueue() substitui o lote anterior: apagaria um envio em andamento.
    const [emAndamento] = await sql`select 1 from "SendQueue" where "UserId" = ${usuario.Id} and "Status" = 'queued' limit 1`;
    if (emAndamento) return 0;

    await assertCanSend(usuario.Id);
    const { remainingToday } = await planUsage(usuario.Id, usuario.Plan);
    // Sem ritmo: sai até o limite do dia. O ritmo (diasRestantes) ficou pronto e
    // desligado: o dono quer os 50 por dia nas primeiras semanas e mais vaga na base,
    // não menos envio (11/11/2026). "Depois a gente pode esticar."
    const principal = await getMatches(usuario.Id);

    // Segundo perfil (perfis.js): o dia é dividido pela cota dele, e o que um perfil
    // não usa por falta de vaga vai para o outro. Sem currículo, ele fica de fora.
    const extra = await extraAtivo(usuario.Id, usuario.Plan);
    if (extra?.Dados?.CvPath) {
        const doExtra = (await getMatches(usuario.Id, String(extra.Id)))
            .filter((m) => !principal.some((p) => String(p.id) === String(m.id)));
        const cota = dividirCota(remainingToday, extra.Cota, principal.length, doExtra.length);
        const lote = juntarLotes(escolherVagas(principal, cota.principal), escolherVagas(doExtra, cota.extra), extra.Id);
        if (lote.length) await enqueue(usuario.Id, lote);
        return lote.length;
    }

    const ids = escolherVagas(principal, remainingToday);
    if (ids.length) await enqueue(usuario.Id, ids);
    return ids.length;
}

let concluidoEm = '';
let rodando = false;

/** Chamado a cada minuto pelo agendador do worker. Roda uma vez por dia. */
export async function tickAutoEnvio(agora = Date.now()) {
    const dia = new Date(agora).toISOString().slice(0, 10);
    if (rodando || concluidoEm === dia || !horaDeEnviar(agora)) return;
    rodando = true;
    try {
        const usuarios = await sql`
            select "Id", "Plan" from "Users"
            where "AutoEnvio" = true and ("AutoEnvioUltimo" is null or "AutoEnvioUltimo" < current_date)`;
        for (const u of usuarios) {
            if (!planOf(u.Plan).autoSend) continue;
            // Marca antes de enviar: uma falha não repete o envio no tique seguinte.
            await sql`update "Users" set "AutoEnvioUltimo" = current_date where "Id" = ${u.Id}`;
            try {
                const n = await enviarDoDia(u);
                console.log(`🤖 envio automático: user ${u.Id}, ${n} vaga(s)`);
                // Aviso no celular (push.js): nunca lança, não atrapalha o envio.
                await avisar(u.Id, 'envio', avisoEnvio(n));
            } catch (e) {
                console.warn(`envio automático não saiu para user ${u.Id}: ${e.message}`);
            }
        }
        concluidoEm = dia;
    } finally {
        rodando = false;
    }
}
