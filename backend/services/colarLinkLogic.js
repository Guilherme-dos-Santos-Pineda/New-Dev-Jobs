// =========================
// "Colar link de vaga" (04/12/2026), a regra PURA
// =========================
// Pedido de usuário: achou a vaga no LinkedIn, quer mandar daqui. Só serve com
// email no texto: post de recrutador costuma ter ("envie para fulano@..."),
// anúncio do LinkedIn Jobs quase nunca (6 de 6 links dele sem email). O post
// público do LinkedIn é lido de graça, direto do servidor: a página traz o texto
// inteiro num JSON-LD (SocialMediaPosting.articleBody).

const HOSTS_LINKEDIN = /(^|\.)linkedin\.com$/i;

/**
 * Que link é este?
 * @returns {{tipo: 'post'|'vaga'|'curto', id?: string, url: string} | null}
 */
export function tipoDoLink(bruto) {
    let u;
    try { u = new URL(String(bruto || '').trim()); } catch { return null; }
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.toLowerCase();
    if (host === 'lnkd.in') return { tipo: 'curto', url: u.href };
    if (!HOSTS_LINKEDIN.test(host)) return null;
    const caminho = decodeURIComponent(u.pathname);

    const vaga = caminho.match(/\/jobs\/view\/(?:[^/]*?-)?(\d{6,})/) || [null, u.searchParams.get('currentJobId')];
    if (vaga[1] && /^\d{6,}$/.test(vaga[1])) {
        return { tipo: 'vaga', id: vaga[1], url: `https://www.linkedin.com/jobs/view/${vaga[1]}/` };
    }
    const post = caminho.match(/activity-(\d{15,})/) || caminho.match(/urn:li:(?:activity|share|ugcPost):(\d{15,})/);
    if (post) {
        // Sem a query (rastreio do app do LinkedIn) e com o host principal.
        return { tipo: 'post', id: post[1], url: `https://www.linkedin.com${u.pathname}` };
    }
    return null;
}

const entidades = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
function semHtml(s) {
    return String(s || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|li|div|h\d)>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => {
            if (entidades[e.toLowerCase()]) return entidades[e.toLowerCase()];
            if (/^#x/i.test(e)) return String.fromCodePoint(parseInt(e.slice(2), 16));
            if (/^#\d/.test(e)) return String.fromCodePoint(Number(e.slice(1)));
            return m;
        })
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * Post público do LinkedIn → item no formato de processarPosts (scraper.js).
 * Devolve null se a página não trouxer o post (pede login, post apagado).
 */
export function postDoHtml(html, idDoLink) {
    for (const m of String(html || '').matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
        let d;
        try { d = JSON.parse(m[1]); } catch { continue; }
        if (d?.['@type'] !== 'SocialMediaPosting' || !d.articleBody) continue;
        // O id da base é o da atividade (é o que o monitoramento grava): link de
        // "share" ou "ugcPost" traz outro número, e o @id da página traz o certo.
        const id = String(d['@id'] || '').match(/activity-(\d{15,})/)?.[1] || idDoLink;
        if (!id) return null;
        const autorUrl = String(d.author?.url || '').replace(/^https?:\/\/[a-z]{2,3}\.linkedin\.com/i, 'https://www.linkedin.com');
        return {
            id,
            content: String(d.articleBody).slice(0, 8000),
            author: { name: d.author?.name || null, linkedinUrl: /\/in\/|\/company\//.test(autorUrl) ? autorUrl : null },
            linkedinUrl: String(d['@id'] || '').replace(/^https?:\/\/[a-z]{2,3}\.linkedin\.com/i, 'https://www.linkedin.com') || null,
            postedAt: d.datePublished ? { date: d.datePublished } : null,
        };
    }
    return null;
}

/**
 * Anúncio do LinkedIn Jobs (página pública de convidado) → item de processarPosts.
 * O id leva o mesmo prefixo das vagas anunciadas (vagasAnunciadas.js).
 */
export function vagaDoHtml(html, id) {
    const h = String(html || '');
    const titulo = semHtml(h.match(/<h2[^>]*top-card-layout__title[^>]*>([\s\S]*?)<\/h2>/)?.[1]);
    if (!titulo) return null;
    const empresa = semHtml(h.match(/topcard__org-name-link[^>]*>([\s\S]*?)<\/a>/)?.[1]);
    const local = semHtml(h.match(/topcard__flavor--bullet[^>]*>([\s\S]*?)<\/span>/)?.[1]);
    const descricao = semHtml(h.match(/show-more-less-html__markup[^>]*>([\s\S]*?)<\/div>/)?.[1]);
    return {
        id: `vaga-${id}`,
        content: [titulo, empresa, local && `📍 Local: ${local}`, descricao].filter(Boolean).join('\n').slice(0, 8000),
        author: { name: empresa || null, linkedinUrl: null },
        linkedinUrl: `https://www.linkedin.com/jobs/view/${id}/`,
        postedAt: null,
    };
}

/** O que dizer quando o link não virou vaga (estatísticas do processarPosts). */
export function motivoSemVaga(s) {
    if (!s) return 'Não consegui ler esse link.';
    if (s.rejeitados) return 'Esse post foi bloqueado aqui (não é vaga ou é de um autor bloqueado).';
    if (s.semEmail) return 'Essa vaga não tem email no texto: a candidatura é pelo próprio link.';
    if (s.descartadosIA) return 'Não parece ser uma vaga com email para candidatura.';
    return 'Não consegui transformar esse link em vaga.';
}

/** Teto por conta: N links por dia. `usos` são os horários (ms) dos últimos usos. */
export function podeColar(usos = [], agora = Date.now(), teto = 20) {
    const dia = usos.filter((t) => agora - t < 86400000);
    return { ok: dia.length < teto, usos: dia };
}
