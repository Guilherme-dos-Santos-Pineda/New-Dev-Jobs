import { randomUUID } from 'node:crypto';
import sql from '../lib/sql.js';
import { config } from '../config.js';
import {
    donoDaChave, gerarChave, hashDaChave, podeUsarMcp, semChavesDe, chaveDe, MAX_CONVIDADOS,
} from './apiChaveLogic.js';

// Chaves da API / MCP em AppSettings, sem migration:
//   'apiChaves'      { [hash]: { userId, criadaEm } }
//   'mcpConvidados'  { [userId]: { em, por } }       quem o admin chamou para o teste
//   'mcpUso'         { [userId]: { chamadas, envios, ultimoUso } }
// Entra quem é admin ou convidado. Desligar tudo: `node backend/scripts/chave-api.mjs
// --revogar` (vale em até 1 min) ou tirar a pessoa em Admin › Teste do MCP (na hora).

const TTL = 60 * 1000;
let cache = null;
let lidoEm = 0;

// Prova de que a chamada veio do próprio MCP. Nasce com o processo e nunca sai dele.
export const SEGREDO_INTERNO = randomUUID();

async function ler() {
    if (cache && Date.now() - lidoEm < TTL) return cache;
    const linhas = await sql`select "Key", "Value" from "AppSettings" where "Key" in ('apiChaves', 'mcpConvidados')`;
    const de = (k) => { const v = linhas.find((l) => l.Key === k)?.Value; return v && typeof v === 'object' ? v : {}; };
    cache = { chaves: de('apiChaves'), convidados: de('mcpConvidados') };
    lidoEm = Date.now();
    return cache;
}

export function esquecerChaves() { cache = null; }

/** Lê, muda e grava com a linha travada: duas pessoas criando chave juntas não se apagam. */
async function mudar(chave, por, fn) {
    await sql.begin(async (tx) => {
        await tx`insert into "AppSettings" ("Key", "Value") values (${chave}, '{}'::jsonb) on conflict ("Key") do nothing`;
        const [r] = await tx`select "Value" from "AppSettings" where "Key" = ${chave} for update`;
        const novo = fn(r?.Value && typeof r.Value === 'object' ? r.Value : {});
        await tx`update "AppSettings" set "Value" = ${tx.json(novo)}, "UpdatedBy" = ${por}, "UpdatedAt" = now() where "Key" = ${chave}`;
    });
    esquecerChaves();
}

const ehAdmin = (user) => config.isAdminEmail(user.Email) || user.Role === 'admin';

/** Esta pessoa está no teste? (mostra o item no menu do nome) */
export async function estaNoTeste(user) {
    if (ehAdmin(user)) return true;
    // Sem a tabela ou com o banco falhando, o item some; o app segue.
    try { return podeUsarMcp(user.Id, (await ler()).convidados); } catch { return false; }
}

/** Linha de "Users" dona da chave, ou null. */
export async function usuarioDaChave(token) {
    const { chaves, convidados } = await ler();
    const userId = donoDaChave(token, chaves);
    if (!userId) return null;
    const [user] = await sql`select * from "Users" where "Id" = ${userId}`;
    if (!user || !podeUsarMcp(user.Id, convidados, ehAdmin(user))) return null;
    return user;
}

export async function minhaChave(user) {
    return chaveDe((await ler()).chaves, user.Id);
}

/** Cria a chave (troca a antiga) e devolve o texto dela, a única vez que ele existe. */
export async function criarChave(user) {
    const chave = gerarChave();
    await mudar('apiChaves', user.Email, (v) => ({
        ...semChavesDe(v, user.Id), [hashDaChave(chave)]: { userId: String(user.Id), criadaEm: new Date().toISOString() },
    }));
    return chave;
}

export async function cancelarChave(userId, por) {
    await mudar('apiChaves', por, (v) => semChavesDe(v, userId));
}

// ---------- Uso ----------
// Soma em memória e grava a cada 10 minutos por pessoa (ou na hora, se foi envio):
// uma escrita por chamada custaria egress à toa. Reinício perde só o que não gravou.
const pendente = new Map();
const GRAVA_MS = 10 * 60 * 1000;

export async function contarUso(userId, { envio = false } = {}) {
    const id = String(userId);
    const p = pendente.get(id) || { chamadas: 0, envios: 0, gravadoEm: 0 };
    pendente.set(id, p);
    p.chamadas += 1;
    if (envio) p.envios += 1;
    if (!envio && Date.now() - p.gravadoEm < GRAVA_MS) return;
    const { chamadas, envios } = p;
    p.chamadas = 0; p.envios = 0; p.gravadoEm = Date.now();
    // Direto, sem `mudar`: contar uso não pode limpar o cache das chaves.
    await sql.begin(async (tx) => {
        await tx`insert into "AppSettings" ("Key", "Value") values ('mcpUso', '{}'::jsonb) on conflict ("Key") do nothing`;
        const [r] = await tx`select "Value" from "AppSettings" where "Key" = 'mcpUso' for update`;
        const a = r?.Value?.[id] || {};
        const novo = { chamadas: (a.chamadas || 0) + chamadas, envios: (a.envios || 0) + envios, ultimoUso: new Date().toISOString() };
        await tx`update "AppSettings" set "Value" = ${tx.json({ ...(r?.Value || {}), [id]: novo })}, "UpdatedAt" = now() where "Key" = 'mcpUso'`;
    });
}

// ---------- Admin › Teste do MCP ----------

export async function painelMcp() {
    const { chaves, convidados } = await ler();
    const [uso] = await sql`select "Value" from "AppSettings" where "Key" = 'mcpUso'`;
    const ids = [...new Set([...Object.keys(convidados), ...Object.values(chaves).map((c) => String(c.userId))])];
    const pessoas = ids.length ? await sql`
        select "Id", "Name", "Email", "Role", "Plan", "GoogleConnected" from "Users" where "Id"::text = any(${ids}::text[])` : [];
    return {
        max: MAX_CONVIDADOS,
        pessoas: pessoas.map((u) => ({
            id: u.Id, nome: u.Name, email: u.Email, plano: u.Plan, gmail: !!u.GoogleConnected, admin: ehAdmin(u),
            convidadoEm: convidados[u.Id]?.em || null, chave: chaveDe(chaves, u.Id), uso: uso?.Value?.[u.Id] || null,
        })).sort((a, b) => Number(a.admin) - Number(b.admin) || String(b.convidadoEm).localeCompare(String(a.convidadoEm))),
    };
}

/** { ok } ou { erro }. A pessoa cria a própria chave: o admin nunca vê a chave de ninguém. */
export async function convidar(email, por) {
    const [u] = await sql`select "Id", "Email" from "Users" where lower("Email") = lower(${String(email || '').trim()})`;
    if (!u) return { erro: 'Não achei conta com esse email.' };
    let cheio = false;
    await mudar('mcpConvidados', por, (v) => {
        if (Object.hasOwn(v, String(u.Id))) return v;
        if (Object.keys(v).length >= MAX_CONVIDADOS) { cheio = true; return v; }
        return { ...v, [u.Id]: { em: new Date().toISOString(), por } };
    });
    return cheio ? { erro: `O teste já tem ${MAX_CONVIDADOS} convidados. Tire alguém antes.` } : { ok: true };
}

/** Sai do teste e a chave para na hora. */
export async function tirarConvidado(userId, por) {
    await mudar('mcpConvidados', por, (v) => Object.fromEntries(Object.entries(v).filter(([id]) => id !== String(userId))));
    await cancelarChave(userId, por);
}
