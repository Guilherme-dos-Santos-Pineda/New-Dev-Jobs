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
 * { [hash]: { userId, criadaEm } }. Quem entra no teste é `podeUsarMcp`.
 */
export function donoDaChave(token, chaves) {
    if (!ehChaveDaApi(token) || !chaves || typeof chaves !== 'object') return null;
    const entrada = chaves[hashDaChave(token)];
    return entrada?.userId ? String(entrada.userId) : null;
}

// =========================
// Teste com convidados (28/12/2026)
// =========================
export const MAX_CONVIDADOS = 10;

/** Entra no MCP: admin sempre, e quem o admin convidou (AppSettings('mcpConvidados')). */
export function podeUsarMcp(userId, convidados, ehAdmin = false) {
    return !!ehAdmin || !!(convidados && Object.hasOwn(convidados, String(userId)));
}

/** O mapa sem as chaves desta pessoa. Uma chave por pessoa: criar outra troca a antiga. */
export function semChavesDe(chaves, userId) {
    return Object.fromEntries(Object.entries(chaves || {}).filter(([, v]) => String(v?.userId) !== String(userId)));
}

/** { criadaEm } da chave desta pessoa, ou null. O hash não sai daqui. */
export function chaveDe(chaves, userId) {
    const v = Object.values(chaves || {}).find((x) => String(x?.userId) === String(userId));
    return v ? { criadaEm: v.criadaEm || null } : null;
}

// De fora, a chave abre UMA porta: POST /api/mcp. As outras rotas só aceitam a chave
// quando quem chama é o próprio MCP (routes/mcp.js, `interno`), e só estas. Até
// 28/12/2026 ela valia na conta inteira: uma chave vazada mudava o perfil, apagava
// a conta e pulava o `confirmar` do envio.
const DO_MCP = [
    ['GET', /^\/api\/jobs\/(matches|links|\d+)$/],
    ['POST', /^\/api\/jobs\/colar$/],
    ['GET', /^\/api\/applications$/],
    ['POST', /^\/api\/applications(\/preview)?$/],
];
export function rotaAceitaChave(metodo, caminho, interno = false) {
    if (metodo === 'POST' && /^\/api\/mcp\/?$/.test(caminho)) return true;
    return interno === true && DO_MCP.some(([m, re]) => m === metodo && re.test(caminho));
}

// Teto por conta. Um lote de 10 vagas (ler, prévia, enviar) gasta ~35 chamadas.
export const TETO_MCP = { janelaMs: 15 * 60 * 1000, naJanela: 120, noDia: 500, porLote: 10 };

/** Contador em memória: devolve false quando a conta passou do teto. Só chamada aceita conta. */
export function criarContador(teto = TETO_MCP) {
    const usos = new Map(); // userId -> [horários das últimas 24 h]
    return (userId, agora = Date.now()) => {
        const id = String(userId);
        const lista = (usos.get(id) || []).filter((t) => agora - t < 86_400_000);
        const cabe = lista.length < teto.noDia && lista.filter((t) => agora - t < teto.janelaMs).length < teto.naJanela;
        if (cabe) lista.push(agora);
        usos.set(id, lista);
        return cabe;
    };
}
