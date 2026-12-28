// =========================
// Segundo perfil: regra pura (08/12/2026, pedido do dono)
// =========================
// Um perfil a mais na mesma conta (plano pago), com currículo e filtros próprios e
// uma parte da cota do dia. Ex.: "Dev · Brasil" com o currículo em português e
// "Gestão · Exterior" com o currículo em inglês, 10 envios por dia para cada.
//
// O extra NÃO é uma cópia do perfil: guarda só o que é dele (CAMPOS_PROPRIOS) e
// herda o resto do principal. Contato e empresas bloqueadas valem para os dois:
// a empresa onde a pessoa trabalha não pode receber currículo por um perfil só.

/** O que cada perfil tem de seu. Todo o resto vem do perfil principal. */
export const CAMPOS_PROPRIOS = [
    'Skills', 'Levels', 'Modalities', 'Areas', 'StrictLevel', 'StrictModality', 'PostingDays',
    'Region', 'Regions', 'States', 'Cities', 'Contracts', 'RequiredKeywords', 'ShowPcd', 'PodeTrabalharEUA',
    'SalaryMin', 'StrictSalary',
    'Headline', 'CvPath', 'CvName',
];

export const NOME_MAX = 40;
export const MAX_PERFIS_PAGO = 2;

/** Quantos perfis o plano permite. Grátis: 1. */
// Dois perfis só no "Automático + IA" (`perfis: 2`, decisão do dono, 08/12/2026).
export function maxPerfis(plano) {
    return plano?.perfis >= 2 ? MAX_PERFIS_PAGO : 1;
}

/** Só os campos próprios, para gravar em "Dados". */
export function dadosProprios(campos) {
    const saida = {};
    for (const k of CAMPOS_PROPRIOS) if (campos[k] !== undefined) saida[k] = campos[k];
    return saida;
}

/**
 * O perfil que o feed, o match e o envio enxergam. Sem extra, é o principal.
 * Com extra, o principal com os campos do extra por cima. `PerfilId` diz de
 * qual perfil se trata (null = principal).
 */
export function perfilEfetivo(principal, extra) {
    if (!extra) return principal ? { ...principal, PerfilId: null } : principal;
    const dados = extra.Dados || {};
    const proprios = {};
    // Campo que o extra nunca preencheu fica VAZIO, não herdado: herdar as áreas
    // do principal faria o segundo perfil repetir o primeiro em silêncio.
    for (const k of CAMPOS_PROPRIOS) proprios[k] = dados[k] ?? (k === 'Region' ? 'br' : Array.isArray(principal?.[k]) ? [] : null);
    return { ...(principal || {}), ...proprios, PerfilId: String(extra.Id), PerfilNome: extra.Nome };
}

export function limparNome(nome) {
    return String(nome || '').replace(/[<>"\r\n]/g, '').replace(/\s+/g, ' ').trim().slice(0, NOME_MAX);
}

/** A cota do extra fica entre 1 e o limite do dia menos 1 (o principal fica com pelo menos 1). */
export function cotaValida(cota, limiteDoDia) {
    const n = Math.round(Number(cota));
    if (!Number.isFinite(n)) return Math.max(1, Math.floor(limiteDoDia / 2));
    return Math.min(Math.max(1, n), Math.max(1, limiteDoDia - 1));
}

/**
 * Divide o que resta do dia entre os dois perfis. O extra pede `cotaExtra`; o
 * principal fica com o resto. O que um perfil não usa (falta de vaga) passa para
 * o outro: quem pagou não pode ficar sem envio porque um dos perfis tem pouca vaga.
 *
 * @returns {{ principal: number, extra: number }}
 */
export function dividirCota(restam, cotaExtra, vagasPrincipal, vagasExtra) {
    const total = Math.max(0, restam);
    // Cota 0 = o segundo perfil fica de fora do envio automático (só envio manual),
    // nem com a sobra do principal. A tela não grava 0 (cotaValida, mínimo 1): é o
    // admin segurando um perfil novo até a pessoa conferir as vagas (14/12/2026).
    if (Number(cotaExtra) === 0) return { principal: Math.min(total, vagasPrincipal), extra: 0 };
    let extra = Math.min(Math.max(0, cotaExtra), total, vagasExtra);
    let principal = Math.min(total - extra, vagasPrincipal);
    // Sobrou do principal (pouca vaga nele)? O extra usa.
    extra = Math.min(vagasExtra, total - principal);
    return { principal, extra };
}

/**
 * Junta os ids dos dois perfis num lote só, sem repetir vaga (a mesma vaga pode
 * estar nos dois feeds; fica no primeiro que a escolheu).
 *
 * @returns {{ id: string, perfilId: string|null }[]}
 */
export function juntarLotes(idsPrincipal, idsExtra, perfilIdExtra) {
    const vistos = new Set();
    const lote = [];
    for (const id of idsPrincipal) if (!vistos.has(String(id))) { vistos.add(String(id)); lote.push({ id: String(id), perfilId: null }); }
    for (const id of idsExtra) if (!vistos.has(String(id))) { vistos.add(String(id)); lote.push({ id: String(id), perfilId: String(perfilIdExtra) }); }
    return lote;
}
