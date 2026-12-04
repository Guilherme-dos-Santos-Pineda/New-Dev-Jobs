// Vagas que cada pessoa colou por link (colarLink.js). Ficam no feed DELA por 7
// dias, mesmo fora dos filtros do perfil: foi ela quem escolheu. Em memória (o
// processo é um só); um reinício esquece, e a pessoa cola de novo. O envio segue
// com todas as travas (cota, recrutador em 30 dias, bloqueio, domínio).
const DURACAO_MS = 7 * 86400000;
const porPessoa = new Map(); // userId -> Map(jobId -> quando)

export function marcarColada(userId, jobId) {
    const k = String(userId);
    if (!porPessoa.has(k)) porPessoa.set(k, new Map());
    porPessoa.get(k).set(String(jobId), Date.now());
}

export function coladasDe(userId, agora = Date.now()) {
    const m = porPessoa.get(String(userId));
    if (!m) return [];
    for (const [id, t] of m) if (agora - t > DURACAO_MS) m.delete(id);
    return [...m.keys()];
}
