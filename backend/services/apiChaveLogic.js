import { createHash, randomBytes } from 'node:crypto';

// =========================
// Chave pessoal da API / MCP (teste, 06/12/2026), a regra PURA
// =========================
// A chave é mostrada UMA vez e guardada só como hash (sha256): quem lê o banco
// não consegue usá-la. O prefixo `ndj_` deixa o middleware separar a chave do
// token do Supabase sem perguntar a ninguém.

export const PREFIXO = 'ndj_';

export function gerarChave() {
    return PREFIXO + randomBytes(24).toString('base64url');
}

export function ehChaveDaApi(token) {
    return typeof token === 'string' && token.startsWith(PREFIXO) && /^ndj_[A-Za-z0-9_-]{20,64}$/.test(token);
}

export function hashDaChave(chave) {
    return createHash('sha256').update(String(chave)).digest('hex');
}

/**
 * Dono da chave, ou null. `chaves` é o mapa gravado em AppSettings('apiChaves'):
 * { [hash]: { userId, criadaEm } }. `podeUsar(user)` decide quem entra no teste.
 */
export function donoDaChave(token, chaves) {
    if (!ehChaveDaApi(token) || !chaves || typeof chaves !== 'object') return null;
    const entrada = chaves[hashDaChave(token)];
    return entrada?.userId ? String(entrada.userId) : null;
}
