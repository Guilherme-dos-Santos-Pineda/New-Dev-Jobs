import { planOf } from '../config/plans.js';
import { DIAS_POST_ANTIGO } from '../config/idadeVaga.js';

// =========================
// "Esse email voltou" (regra pura, 19/11/2026)
// =========================
// Relato no grupo: um endereço da Randstad que não existe mais recebeu currículo
// de 14 pessoas, e cada uma tomou um bounce no próprio Gmail (bounce em sequência
// derruba a reputação de quem envia). Daqui não dá para saber se a CAIXA existe
// (emailDominio.js só pega domínio morto); quem recebe o bounce sabe.
//
// Contra quem sair avisando tudo: só avisa quem mandou de verdade pelo Gmail
// (Status 'sent') nos últimos 30 dias, com teto por dia, e o endereço só é bloqueado
// com pessoas diferentes (Gmails diferentes) ou com o admin.
//
// O teto era 5 para todo mundo (28/12/2026, relato de usuária: ~30% dos envios do dia
// voltaram). Agora acompanha o plano: 40% dos envios do dia, uma folga sobre os 30%
// do relato. Conta grátis, que é a barata de criar, sobe só de 5 para 8.
//
// O teto maior pede trava maior onde o abuso acontecia: gente com 2 ou 3 contas
// derrubando vaga BOA, que é a recente. Endereço com post dos últimos 90 dias só cai
// com 4 pessoas; o antigo segue com 2. Medido no mesmo dia: 34 dos 44 avisos eram de
// endereço cujo post mais novo tinha mais de 90 dias.

export const PARTE_DOS_ENVIOS = 0.4;
export const TETO_DE_AVISOS = 40;
export const DIAS_PARA_AVISAR = 30;
export const PESSOAS_PARA_BLOQUEAR = 2;
export const PESSOAS_SE_RECENTE = 4;

/** Quantos emails a pessoa pode avisar em 24 horas, pelo plano. */
export function avisosPorDia(plano) {
    return Math.min(TETO_DE_AVISOS, Math.ceil(planOf(plano).dailyLimit * PARTE_DOS_ENVIOS));
}

/** Esta candidatura pode receber o aviso? Devolve o motivo da recusa, ou null. */
export function motivoParaRecusar({ app, avisosHoje, limite }, agora = Date.now()) {
    if (!app) return 'Candidatura não encontrada.';
    if (app.Status !== 'sent') return 'Só dá para avisar sobre email enviado pelo seu Gmail.';
    const enviado = new Date(app.SentAt).getTime();
    if (!Number.isFinite(enviado) || agora - enviado > DIAS_PARA_AVISAR * 86400000) return 'Esse envio tem mais de 30 dias.';
    if (avisosHoje >= limite) return `Você já avisou ${limite} emails nas últimas 24 horas. Tente de novo mais tarde.`;
    return null;
}

/**
 * Bloqueia? `avisos` são as pessoas que avisaram aquele endereço:
 * [{ googleEmail, admin }]. Gmail repetido conta uma vez só, e conta sem Gmail não
 * conta: desconectar apaga o GoogleEmail, e o mesmo Gmail passado de uma conta para
 * a outra valia como duas pessoas. `ultimoPost` é a data do post mais novo com esse
 * endereço; sem data, trata como recente (erra para o lado de não derrubar).
 */
export function deveBloquear(avisos, ultimoPost = null, agora = Date.now()) {
    if (avisos.some((a) => a.admin)) return true;
    const pessoas = new Set(avisos.filter((a) => a.googleEmail).map((a) => a.googleEmail.toLowerCase()));
    const post = ultimoPost ? new Date(ultimoPost).getTime() : agora;
    const recente = agora - post <= DIAS_POST_ANTIGO * 86400000;
    return pessoas.size >= (recente ? PESSOAS_SE_RECENTE : PESSOAS_PARA_BLOQUEAR);
}

/** Todos os endereços da vaga estão bloqueados? (Vaga sem endereço não conta.) */
export function todosBloqueados(lista, bloqueados) {
    return lista.length > 0 && lista.every((e) => bloqueados.has(e));
}
