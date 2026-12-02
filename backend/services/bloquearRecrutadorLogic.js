import { enderecos, dominioDeEmpresa } from './mesmoRecrutador.js';

// =========================
// "Não mandar mais para este recrutador" (02/12/2026), a regra PURA
// =========================
// Pedido de pagantes (25/11/2026): o currículo foi para headhunter que vende
// "currículo ATS" e consultoria, e eles passaram a mandar oferta. O bloqueio já
// existia ("Empresas e palavras bloqueadas" e "Domínios bloqueados" no perfil,
// conferidos por bloqueadaPeloUsuario no feed e no envio), mas ninguém achava, e
// email digitado ali era estragado pelo normalizador de palavra. Agora é um botão
// no detalhe de Enviadas, que só acrescenta o endereço ou o domínio nas listas.

const TETO = 300;

/** O que dá para bloquear a partir do campo Email de uma vaga. */
export function opcoesDeBloqueio(campoEmail) {
    const emails = enderecos(campoEmail);
    const dominios = [...new Set(emails.map((e) => e.split('@')[1]).filter(dominioDeEmpresa))];
    return { emails, dominio: dominios[0] || null };
}

/**
 * Acrescenta o bloqueio nas listas do perfil, sem duplicar.
 * @param {{words: string[], domains: string[]}} atuais
 * @param {string} campoEmail  o Email da vaga
 * @param {'email'|'empresa'} alvo
 * @returns {{ words: string[], domains: string[], adicionados: string[] } | { erro: string }}
 */
export function aplicarBloqueio({ words = [], domains = [] } = {}, campoEmail, alvo) {
    const { emails, dominio } = opcoesDeBloqueio(campoEmail);
    if (!emails.length) return { erro: 'Esta candidatura não tem email.' };
    if (alvo === 'empresa' && !dominio) return { erro: 'Esse email é pessoal (Gmail, Hotmail...): bloqueie só o endereço.' };
    if (alvo !== 'email' && alvo !== 'empresa') return { erro: 'Escolha o que bloquear.' };

    const tem = (lista, x) => lista.some((y) => String(y).toLowerCase() === x);
    const novosW = [...words];
    const novosD = [...domains];
    const adicionados = [];
    if (alvo === 'email') {
        for (const e of emails) if (!tem(novosW, e)) { novosW.push(e); adicionados.push(e); }
    } else if (!tem(novosD, dominio)) {
        novosD.push(dominio);
        adicionados.push(`@${dominio}`);
    }
    if (novosW.length > TETO || novosD.length > TETO) return { erro: 'Sua lista de bloqueio está cheia. Tire alguns itens em Meu perfil.' };
    return { words: novosW, domains: novosD, adicionados };
}
