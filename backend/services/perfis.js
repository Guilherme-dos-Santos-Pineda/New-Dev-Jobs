import sql from '../lib/sql.js';
import { planOf } from '../config/plans.js';
import { perfilEfetivo, maxPerfis } from './perfisLogic.js';

// Segundo perfil (migration 0033): banco. A regra pura está em perfisLogic.js.

let temTabela = null;

/** Sem a migration 0033 tudo funciona com um perfil só. */
export async function perfisDisponivel() {
    if (temTabela === null) {
        const [t] = await sql`select 1 from information_schema.tables where table_name = 'PerfisExtras'`;
        temTabela = !!t;
    }
    return temTabela;
}

/** O perfil extra da pessoa, se o plano dela permite. Senão, null. */
export async function extraAtivo(userId, planoNome) {
    if (!(await perfisDisponivel())) return null;
    let plano = planoNome;
    if (plano === undefined) [{ Plan: plano } = {}] = await sql`select "Plan" from "Users" where "Id" = ${userId}`;
    if (maxPerfis(planOf(plano)) < 2) return null;
    const [extra] = await sql`select * from "PerfisExtras" where "UserId" = ${userId} order by "Id" limit 1`;
    return extra || null;
}

/** O extra, mesmo com o plano vencido (para a tela mostrar e o envio NÃO usar). */
export async function extraGuardado(userId) {
    if (!(await perfisDisponivel())) return null;
    const [extra] = await sql`select * from "PerfisExtras" where "UserId" = ${userId} order by "Id" limit 1`;
    return extra || null;
}

/**
 * O perfil que o feed e o envio usam. `perfilId` vazio = principal. Perfil extra
 * de outra pessoa, apagado ou com o plano vencido = null (o chamador recusa).
 */
export async function perfilDoUsuario(userId, perfilId = null) {
    const [principal] = await sql`select * from "Profiles" where "UserId" = ${userId}`;
    if (!perfilId) return perfilEfetivo(principal, null);
    const extra = await extraAtivo(userId);
    if (!extra || String(extra.Id) !== String(perfilId)) return null;
    return perfilEfetivo(principal, extra);
}
