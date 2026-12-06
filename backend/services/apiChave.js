import sql from '../lib/sql.js';
import { config } from '../config.js';
import { donoDaChave } from './apiChaveLogic.js';

// Chaves da API / MCP em AppSettings('apiChaves'), sem migration (teste de 06/12/2026).
// Só o dono (ADMIN_EMAILS) entra: a chave de outra pessoa é recusada mesmo se existir.
// Desligar o teste: `node backend/scripts/chave-api.mjs --revogar` (vale em até 1 min).

const TTL = 60 * 1000;
let cache = null;
let lidoEm = 0;

async function chaves() {
    if (cache && Date.now() - lidoEm < TTL) return cache;
    const [r] = await sql`select "Value" from "AppSettings" where "Key" = 'apiChaves'`;
    cache = r?.Value && typeof r.Value === 'object' ? r.Value : {};
    lidoEm = Date.now();
    return cache;
}

export function esquecerChaves() { cache = null; }

/** Linha de "Users" dona da chave, ou null. */
export async function usuarioDaChave(token) {
    const userId = donoDaChave(token, await chaves());
    if (!userId) return null;
    const [user] = await sql`select * from "Users" where "Id" = ${userId}`;
    if (!user || !config.isAdminEmail(user.Email)) return null;
    return user;
}
