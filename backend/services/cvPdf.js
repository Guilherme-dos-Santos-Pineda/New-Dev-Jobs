import { PDFDocument, PDFString, StandardFonts, rgb } from 'pdf-lib';

// =========================
// Currículo (JSON da IA) → PDF, no servidor
// =========================
// A versão do currículo por tipo de vaga (cvVersoes.js) vai anexada no envio,
// sem a pessoa baixar nada. Na tela o PDF sai pelo window.print; aqui não há
// navegador, então o PDF é montado à mão com pdf-lib (JS puro, sem Chrome: a VM
// tem 1 GB).
//
// Fonte padrão do PDF (Helvetica, WinAnsi): cobre os acentos do português e do
// espanhol. O que ela não desenha (emoji, setas) sai do texto em vez de quebrar.
//
// Lembrete entre colchetes ("[quantos usuários?]") é um dado que só a pessoa
// sabe. Num anexo que vai direto ao recrutador ele não pode aparecer: sai aqui.

const A4 = [595.28, 841.89];
const MARGEM = 46;
const COR_TEXTO = rgb(0.13, 0.13, 0.13);
const COR_SUAVE = rgb(0.4, 0.4, 0.4);
const COR_TITULO = rgb(0.2, 0.2, 0.2);
const COR_LINHA = rgb(0.8, 0.8, 0.8);

const ROTULOS = {
    pt: { resumo: 'Resumo profissional', habilidades: 'Habilidades', experiencia: 'Experiência', projetos: 'Projetos', formacao: 'Formação', certificacoes: 'Certificações', idiomas: 'Idiomas', tecnologias: 'Tecnologias', stack: 'Stack' },
    en: { resumo: 'Professional summary', habilidades: 'Skills', experiencia: 'Experience', projetos: 'Projects', formacao: 'Education', certificacoes: 'Certifications', idiomas: 'Languages', tecnologias: 'Technologies', stack: 'Stack' },
};

/** Tira os lembretes entre colchetes e os espaços que sobram. */
export function semLembretes(texto) {
    return String(texto ?? '')
        .replace(/\s*\[[^\]\n]{0,120}\]/g, '')
        .replace(/\(\s*\)/g, '')
        .replace(/\s+([,.;:])/g, '$1')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

/** Quebra o texto em linhas que cabem na largura. */
function quebrar(texto, fonte, tamanho, largura) {
    return quebrarRico([{ t: texto, f: fonte }], tamanho, largura).map((l) => l.map((p) => p.t).join(''));
}

/**
 * Quebra texto com trechos em fontes diferentes ("Categoria:" em negrito, o
 * resto normal). Devolve linhas; cada linha é uma lista de { t, f }.
 */
function quebrarRico(trechos, tamanho, largura) {
    const palavras = [];
    for (const { t, f } of trechos) {
        const partes = String(t ?? '').split(/(\s+)/);
        for (const p of partes) {
            if (!p) continue;
            if (/^\s+$/.test(p)) { if (palavras.length) palavras[palavras.length - 1].espaco = true; continue; }
            palavras.push({ t: p, f, espaco: false });
        }
    }
    const linhas = [];
    let atual = [], larg = 0;
    for (let i = 0; i < palavras.length; i++) {
        const w = palavras[i];
        const sep = atual.length && palavras[i - 1].espaco ? ' ' : '';
        const extra = w.f.widthOfTextAtSize(sep + w.t, tamanho);
        if (atual.length && larg + extra > largura) {
            linhas.push(atual); atual = []; larg = 0;
            atual.push({ t: w.t, f: w.f }); larg = w.f.widthOfTextAtSize(w.t, tamanho);
        } else {
            atual.push({ t: sep + w.t, f: w.f }); larg += extra;
        }
    }
    if (atual.length) linhas.push(atual);
    return linhas;
}

const larguraRica = (linha, tamanho) => linha.reduce((s, p) => s + p.f.widthOfTextAtSize(p.t, tamanho), 0);

// Pedaço do contato que vira link no PDF (email, LinkedIn, GitHub, site).
function linkDoContato(pedaco) {
    const s = pedaco.trim();
    if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(s)) return `mailto:${s}`;
    if (/^(https?:\/\/)?(www\.)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(s) && /[a-z]{2,}\//i.test(s + '/')) {
        return /^https?:\/\//i.test(s) ? s : `https://${s}`;
    }
    return null;
}

/**
 * Monta o PDF. `cv` tem o formato de `curriculoReescrito` (analiseCvLogic.lerResposta).
 * Se a última página sair quase vazia (uma linha sobrando, como no relato de
 * 09/12/2026), refaz um pouco mais compacto.
 * @returns {Promise<Buffer>}
 */
export async function curriculoEmPdf(cv, { lang = 'pt' } = {}) {
    let melhor = null;
    for (const escala of [1, 0.96, 0.92, 0.88]) {
        const r = await montar(cv, lang, escala);
        if (!melhor || r.paginas < melhor.paginas) melhor = r;
        if (r.paginas === 1 || r.usoUltima >= 0.2) { melhor = r.paginas <= melhor.paginas ? r : melhor; break; }
    }
    return melhor.buffer;
}

async function montar(cv, lang, escala) {
    const R = ROTULOS[lang === 'en' ? 'en' : 'pt'];
    const doc = await PDFDocument.create();
    const normal = await doc.embedFont(StandardFonts.Helvetica);
    const negrito = await doc.embedFont(StandardFonts.HelveticaBold);
    doc.setTitle(semLembretes(cv?.nome) || 'Curriculo');
    const S = (n) => n * escala;

    // Caractere que a fonte não desenha sai (emoji, seta): o PDF não pode quebrar por um ícone.
    const desenhavel = new Map();
    const limpo = (s) => [...semLembretes(s)].filter((c) => {
        if (!desenhavel.has(c)) {
            try { normal.encodeText(c); desenhavel.set(c, true); } catch { desenhavel.set(c, false); }
        }
        return desenhavel.get(c);
    }).join('');

    const largura = A4[0] - MARGEM * 2;
    const util = A4[1] - MARGEM * 2;
    let pagina = doc.addPage(A4);
    let y = A4[1] - MARGEM;
    const espaco = (h) => {
        if (y - h < MARGEM) { pagina = doc.addPage(A4); y = A4[1] - MARGEM; }
    };
    // Trechos seguidos na mesma fonte saem num traço só: palavra a palavra, o leitor de PDF
    // que troca a fonte por outra de largura diferente grudava as palavras.
    const desenharLinha = (linha, x, tamanho, cor) => {
        const runs = [];
        for (const p of linha) {
            const ult = runs[runs.length - 1];
            if (ult && ult.f === p.f) ult.t += p.t; else runs.push({ ...p });
        }
        for (const p of runs) {
            pagina.drawText(p.t, { x, y: y - tamanho, size: tamanho, font: p.f, color: cor });
            x += p.f.widthOfTextAtSize(p.t, tamanho);
        }
    };
    const link = (url, x, largLink, tamanho) => {
        const annot = doc.context.obj({
            Type: 'Annot', Subtype: 'Link', Rect: [x, y - tamanho - 2, x + largLink, y + 1], Border: [0, 0, 0],
            A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
        });
        pagina.node.addAnnot(doc.context.register(annot));
    };

    // Parágrafo (com trechos em negrito), alinhado à esquerda ou centralizado.
    const escrever = (trechos, { tamanho = 10, cor = COR_TEXTO, recuo = 0, depois = 2, centro = false, entre = 1.32 } = {}) => {
        tamanho = S(tamanho);
        const tr = (Array.isArray(trechos) ? trechos : [{ t: trechos, f: normal }])
            .map((p) => ({ t: (/^\s/.test(p.t ?? '') ? ' ' : '') + limpo(p.t), f: p.f || normal })).filter((p) => p.t.trim());
        if (!tr.length) return;
        for (const linha of quebrarRico(tr, tamanho, largura - recuo)) {
            espaco(tamanho * entre);
            const x = centro ? MARGEM + (largura - larguraRica(linha, tamanho)) / 2 : MARGEM + recuo;
            desenharLinha(linha, x, tamanho, cor);
            y -= tamanho * entre;
        }
        y -= S(depois);
    };
    // Item com marcador e recuo pendurado: a segunda linha começa embaixo do texto, não do "•".
    const item = (texto, { recuo = 0 } = {}) => {
        const t = limpo(texto);
        if (!t) return;
        const tam = S(10), entre = tam * 1.32;
        const linhas = quebrar(t, normal, tam, largura - recuo - S(12));
        linhas.forEach((l, i) => {
            espaco(entre);
            if (i === 0) pagina.drawText('•', { x: MARGEM + recuo + S(2), y: y - tam, size: tam, font: normal, color: COR_TEXTO });
            pagina.drawText(l, { x: MARGEM + recuo + S(12), y: y - tam, size: tam, font: normal, color: COR_TEXTO });
            y -= entre;
        });
        y -= S(1.5);
    };
    const itens = (lista) => { for (const i of lista || []) item(i); };
    const secao = (titulo) => {
        espaco(S(46));
        y -= S(9);
        escrever([{ t: titulo.toUpperCase(), f: negrito }], { tamanho: 9.5, cor: COR_TITULO, depois: 0 });
        y -= S(1);
        pagina.drawLine({ start: { x: MARGEM, y }, end: { x: A4[0] - MARGEM, y }, thickness: 0.5, color: COR_LINHA });
        y -= S(7);
    };
    // "Cargo · Empresa" à esquerda e o período à direita, na mesma linha (como no currículo original).
    const cabecalho = (principal, secundario, periodo) => {
        const tam = S(10.5), tamP = S(9);
        const esq = [{ t: limpo(principal), f: negrito }, ...(limpo(secundario) ? [{ t: `  ·  ${limpo(secundario)}`, f: normal }] : [])].filter((p) => p.t);
        const per = limpo(periodo);
        const largPer = per ? normal.widthOfTextAtSize(per, tamP) : 0;
        const cabe = largura - largPer - S(14);
        const juntos = per && cabe > largura * 0.5;
        const linhas = esq.length ? quebrarRico(esq, tam, juntos ? cabe : largura) : [];
        espaco(tam * 1.32 * Math.max(1, linhas.length) + S(28));
        linhas.forEach((l, i) => {
            desenharLinha(l, MARGEM, tam, COR_TEXTO);
            if (i === 0 && juntos) {
                pagina.drawText(per, { x: A4[0] - MARGEM - largPer, y: y - tam + (tam - tamP) / 2, size: tamP, font: normal, color: COR_SUAVE });
            }
            y -= tam * 1.32;
        });
        if (per && !juntos) escrever(per, { tamanho: 9, cor: COR_SUAVE, depois: 1 });
        y -= S(2);
    };

    // Cabeçalho: nome, cargo e contato centralizados; email e links clicáveis.
    escrever([{ t: cv?.nome, f: negrito }], { tamanho: 19, centro: true, depois: 3 });
    escrever(cv?.titulo, { tamanho: 11.5, cor: COR_SUAVE, centro: true, depois: 2 });
    const contato = limpo(cv?.contato);
    if (contato) {
        const tam = S(9.5), sep = '  •  ';
        const pedacos = contato.split(/\s*[•|·]\s*|\s{2,}|\s+-\s+/).map((p) => p.trim()).filter(Boolean);
        const linhas = [[]];
        for (const p of pedacos) {
            const atual = linhas[linhas.length - 1];
            const teste = [...atual, p].join(sep);
            if (atual.length && normal.widthOfTextAtSize(teste, tam) > largura) linhas.push([p]);
            else atual.push(p);
        }
        for (const l of linhas) {
            espaco(tam * 1.35);
            let x = MARGEM + (largura - normal.widthOfTextAtSize(l.join(sep), tam)) / 2;
            l.forEach((p, i) => {
                const larg = normal.widthOfTextAtSize(p, tam);
                pagina.drawText(p, { x, y: y - tam, size: tam, font: normal, color: COR_SUAVE });
                const url = linkDoContato(p);
                if (url) link(url, x, larg, tam);
                x += larg;
                if (i < l.length - 1) {
                    pagina.drawText(sep, { x, y: y - tam, size: tam, font: normal, color: COR_SUAVE });
                    x += normal.widthOfTextAtSize(sep, tam);
                }
            });
            y -= tam * 1.35;
        }
    }
    y -= S(4);

    if (limpo(cv?.resumoProfissional)) { secao(R.resumo); escrever(cv.resumoProfissional); }
    if (cv?.habilidades?.length) {
        secao(R.habilidades);
        for (const h of cv.habilidades) {
            escrever(limpo(h.categoria) ? [{ t: `${h.categoria}:`, f: negrito }, { t: ` ${h.itens}`, f: normal }] : h.itens, { depois: 3 });
        }
    }
    if (cv?.experiencias?.length) {
        secao(R.experiencia);
        for (const e of cv.experiencias) {
            cabecalho(e.cargo, e.empresa, e.periodo);
            itens(e.atividades);
            if (limpo(e.tecnologias)) escrever(`${R.tecnologias}: ${e.tecnologias}`, { tamanho: 9, cor: COR_SUAVE });
            y -= S(6);
        }
    }
    if (cv?.projetos?.length) {
        secao(R.projetos);
        for (const p of cv.projetos) {
            cabecalho(p.nome, '', '');
            itens(p.descricao);
            if (limpo(p.stack)) escrever(`${R.stack}: ${p.stack}`, { tamanho: 9, cor: COR_SUAVE });
            y -= S(6);
        }
    }
    if (cv?.formacao?.length) {
        secao(R.formacao);
        for (const f of cv.formacao) cabecalho(f.curso, f.instituicao, f.periodo);
    }
    if (cv?.certificacoes?.length) { secao(R.certificacoes); itens(cv.certificacoes); }
    if (cv?.idiomas?.length) {
        secao(R.idiomas);
        escrever(cv.idiomas.flatMap((i, n) => [
            ...(n ? [{ t: '   •   ', f: normal }] : []),
            { t: limpo(i.idioma) + (limpo(i.nivel) ? ':' : ''), f: negrito },
            ...(limpo(i.nivel) ? [{ t: ` ${i.nivel}`, f: normal }] : []),
        ]));
    }

    const paginas = doc.getPageCount();
    const usoUltima = (A4[1] - MARGEM - y) / util;
    return { buffer: Buffer.from(await doc.save()), paginas, usoUltima };
}

/** Nome do anexo: "Curriculo - Fulano de Tal.pdf", só com caractere seguro em nome de arquivo. */
export function nomeDoAnexo(nome) {
    const base = semLembretes(nome).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w .-]/g, '').replace(/\s+/g, ' ').trim();
    return `Curriculo${base ? ` - ${base}` : ''}.pdf`;
}
