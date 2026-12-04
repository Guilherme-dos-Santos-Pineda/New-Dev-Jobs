import sql from '../lib/sql.js';
import { processarPosts } from './scraper.js';
import { tipoDoLink, postDoHtml, vagaDoHtml, motivoSemVaga, podeColar } from './colarLinkLogic.js';
import { marcarColada } from './vagasColadas.js';
import { invalidateMatches, getMatches } from './jobsQuery.js';

// =========================
// "Colar link de vaga" (04/12/2026): o IO. A regra está em colarLinkLogic.js.
// =========================
// O link vira vaga pelo MESMO caminho do monitoramento (processarPosts: IA só com
// email, emailConfirmadoNoTexto, classifyJob, dedup), então entra na base de
// todo mundo. Para quem colou, ela aparece no feed mesmo fora dos filtros.
// Custo zero: a página pública do post é lida direto, sem Apify.

const usosPorConta = new Map();
let usosHoje = { dia: '', n: 0 };
const TETO_GERAL = 400; // por dia, somando todo mundo: o LinkedIn devolve 429 se exagerar

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';

async function baixar(url) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
    return { status: r.status, url: r.url, html: r.ok ? await r.text() : '' };
}

export class ColarErro extends Error {
    constructor(message, status = 422) { super(message); this.status = status; }
}

export async function colarLink(userId, urlBruta) {
    let link = tipoDoLink(urlBruta);
    if (!link) throw new ColarErro('Por enquanto só dá para colar link do LinkedIn (post ou vaga).', 400);

    const k = String(userId);
    const { ok, usos } = podeColar(usosPorConta.get(k));
    if (!ok) throw new ColarErro('Você já colou 20 links hoje. Amanhã tem mais.', 429);
    const dia = new Date().toISOString().slice(0, 10);
    if (usosHoje.dia !== dia) usosHoje = { dia, n: 0 };
    if (usosHoje.n >= TETO_GERAL) throw new ColarErro('Muitos links lidos hoje. Tente amanhã.', 429);
    usosPorConta.set(k, [...usos, Date.now()]);
    usosHoje.n += 1;

    // lnkd.in: segue o redirecionamento e descobre o link de verdade.
    if (link.tipo === 'curto') {
        const r = await baixar(link.url).catch(() => null);
        link = r?.url ? tipoDoLink(r.url) : null;
        if (!link) throw new ColarErro('Esse link encurtado não leva a um post ou vaga do LinkedIn.', 400);
    }

    // Anúncio: a página de convidado (a mesma do botão "ver vaga" sem login) é a
    // que traz a descrição; a /jobs/view/ costuma responder 429 para quem não está logado.
    let r = await baixar(link.tipo === 'vaga' ? `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${link.id}` : link.url).catch(() => null);
    if (!r?.html && link.tipo === 'vaga') r = await baixar(link.url).catch(() => null);
    if (!r?.html) {
        throw new ColarErro(r?.status === 429
            ? 'O LinkedIn não deixou ler agora. Tente de novo em alguns minutos.'
            : 'Não consegui abrir esse link. Ele é público?', 502);
    }
    const item = link.tipo === 'post' ? postDoHtml(r.html, link.id) : vagaDoHtml(r.html, link.id);
    if (!item) {
        throw new ColarErro(link.tipo === 'vaga'
            ? 'Não consegui ler esse anúncio. Ele pode ter sido encerrado.'
            : 'Não consegui ler esse post. Confira se ele é público.', 422);
    }

    const s = await processarPosts([item], { fonte: 'colado', comIds: true });
    const jobId = s.jobIds?.[0];
    if (!jobId) return { ok: false, motivo: motivoSemVaga(s), anuncio: link.tipo === 'vaga', url: link.url };

    const [ja] = await sql`select "Id" from "Applications" where "UserId" = ${userId} and "JobId" = ${jobId}`;
    if (ja) return { ok: false, motivo: 'Você já mandou currículo para essa vaga (está em Enviadas).', url: link.url };

    marcarColada(userId, jobId);
    invalidateMatches(userId);
    const vaga = (await getMatches(userId)).find((v) => String(v.id) === String(jobId));
    if (!vaga) return { ok: false, motivo: 'Essa vaga saiu da sua lista (um 👎 seu, ou o email dela voltou).', url: link.url };
    const { email, description, ...semContato } = vaga;
    return { ok: true, nova: s.novos > 0, vaga: semContato };
}
