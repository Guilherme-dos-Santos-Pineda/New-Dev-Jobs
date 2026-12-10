import fs from 'node:fs';
import { PDFDocument, PDFString, StandardFonts, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { normalizarEstilo, FONTES, CORES } from './cvEstiloLogic.js';

// =========================
// Currículo (JSON da IA) → PDF, no servidor
// =========================
// A versão do currículo por tipo de vaga (cvVersoes.js) vai anexada no envio,
// sem a pessoa baixar nada. Na tela o PDF sai pelo window.print; aqui não há
// navegador, então o PDF é montado à mão com pdf-lib (JS puro, sem Chrome: a VM
// tem 1 GB).
//
// Fonte padrão do PDF (Helvetica, WinAnsi): cobre os acentos do português e do
// espanhol. No "Automático + IA" a pessoa escolhe outra (cvEstiloLogic.js), embutida
// só com as letras usadas. O que a fonte não desenha (emoji, setas) sai do texto.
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

// Largura de texto guardada por fonte: com fonte embutida cada medida custa ~0,2 ms
// (o fontkit monta a linha a cada chamada), e o currículo mede milhares de palavras.
// A largura é linear no tamanho: guarda a de tamanho 1 e multiplica.
const larguras = new Map();
function larg(fonte, texto, tamanho) {
    const chave = `${fonte.idLargura || '?'}:${texto}`;
    let w = larguras.get(chave);
    if (w === undefined) {
        if (larguras.size > 60000) larguras.clear();
        w = fonte.widthOfTextAtSize(texto, 1000) / 1000;
        if (fonte.idLargura) larguras.set(chave, w);
    }
    return w * tamanho;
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
    let atual = [], ocupado = 0;
    for (let i = 0; i < palavras.length; i++) {
        const w = palavras[i];
        const sep = atual.length && palavras[i - 1].espaco ? ' ' : '';
        const extra = larg(w.f, sep + w.t, tamanho);
        if (atual.length && ocupado + extra > largura) {
            linhas.push(atual); atual = []; ocupado = 0;
            atual.push({ t: w.t, f: w.f }); ocupado = larg(w.f, w.t, tamanho);
        } else {
            atual.push({ t: sep + w.t, f: w.f }); ocupado += extra;
        }
    }
    if (atual.length) linhas.push(atual);
    return linhas;
}

const larguraRica = (linha, tamanho) => linha.reduce((s, p) => s + larg(p.f, p.t, tamanho), 0);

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
 * `estilo` (cvEstiloLogic.js) troca fonte, tamanho, layout, cor, espaçamento e a
 * ordem das seções; sem ele, sai o padrão. Se a última página sair quase vazia
 * (uma linha sobrando, como no relato de 09/12/2026), refaz um pouco mais compacto.
 * @returns {Promise<Buffer>}
 */
export async function curriculoEmPdf(cv, { lang = 'pt', estilo = null } = {}) {
    const e = normalizarEstilo(estilo);
    // Primeiro só MEDE (sem desenhar nem salvar) cada escala; desenha uma vez, na escolhida.
    // Desenhar com fonte embutida custa ~2 ms por linha: medir quatro vezes e desenhar uma
    // levou a prévia de ~1,2 s para a casa dos 200 ms.
    let melhor = null;
    for (const escala of [1, 0.96, 0.92, 0.88]) {
        const r = await montar(cv, lang, escala, e, false);
        if (!melhor || r.paginas < melhor.paginas) melhor = { ...r, escala };
        if (r.paginas === 1 || r.usoUltima >= 0.2) { if (r.paginas <= melhor.paginas) melhor = { ...r, escala }; break; }
    }
    return (await montar(cv, lang, melhor.escala, e, true)).buffer;
}

// Arquivos das fontes (OFL, em backend/assets/fontes), lidos uma vez só.
const bytesDeFonte = new Map();
function lerFonte(arquivo, peso) {
    const chave = `${arquivo}-${peso}`;
    if (!bytesDeFonte.has(chave)) {
        bytesDeFonte.set(chave, fs.readFileSync(new URL(`../assets/fontes/${arquivo}-latin-${peso}-normal.woff`, import.meta.url)));
    }
    return bytesDeFonte.get(chave);
}

// O pdf-lib passa cada linha pelo `layout` do fontkit (ligaduras, ajustes do OpenType):
// ~2 ms por linha, e o PDF nem usa os ajustes (desenha cada letra pela largura dela).
// Letra a letra, guardado, dá o mesmo desenho em uma fração do tempo.
function letraALetra(pdfFont) {
    const fk = pdfFont.embedder?.font;
    if (!fk?.glyphForCodePoint) return;
    const glifos = new Map();
    fk.layout = (texto) => ({
        glyphs: Array.from(String(texto), (c) => {
            let g = glifos.get(c);
            if (!g) { g = fk.glyphForCodePoint(c.codePointAt(0)); glifos.set(c, g); }
            return g;
        }),
    });
}

async function fontesDoEstilo(doc, fonte) {
    const arquivo = FONTES[fonte]?.arquivo;
    if (arquivo) {
        try {
            doc.registerFontkit(fontkit);
            const normal = await doc.embedFont(lerFonte(arquivo, 400), { subset: true });
            const negrito = await doc.embedFont(lerFonte(arquivo, 700), { subset: true });
            normal.idLargura = `${arquivo}-400`; negrito.idLargura = `${arquivo}-700`;
            letraALetra(normal); letraALetra(negrito);
            return { normal, negrito };
        } catch (err) {
            console.warn(`cv-pdf: fonte ${fonte} falhou, vai Helvetica (${err.message})`);
        }
    }
    const normal = await doc.embedFont(StandardFonts.Helvetica);
    const negrito = await doc.embedFont(StandardFonts.HelveticaBold);
    normal.idLargura = 'helvetica-400'; negrito.idLargura = 'helvetica-700';
    return { normal, negrito };
}

const ESPACO = { compacto: { gap: 0.75, entre: 1.24 }, normal: { gap: 1, entre: 1.32 }, amplo: { gap: 1.25, entre: 1.42 } };

async function montar(cv, lang, escala, estilo, desenhar = true) {
    const R = ROTULOS[lang === 'en' ? 'en' : 'pt'];
    const doc = await PDFDocument.create();
    const { normal, negrito } = await fontesDoEstilo(doc, estilo.fonte);
    doc.setTitle(semLembretes(cv?.nome) || 'Curriculo');
    const esp = ESPACO[estilo.espacamento] || ESPACO.normal;
    const fator = estilo.tamanho / 10;
    const S = (n) => n * escala * fator;          // tamanho de letra
    const G = (n) => n * escala * esp.gap;       // espaço entre blocos
    const ENTRE = esp.entre;
    const layout = estilo.layout;
    const [cr, cg, cb] = (CORES[estilo.cor] || CORES.grafite).rgb;
    const COR_DESTAQUE = rgb(cr, cg, cb);
    const COR_FAIXA = rgb(1 - (1 - cr) * 0.12, 1 - (1 - cg) * 0.12, 1 - (1 - cb) * 0.12);
    const corNome = layout === 'classico' ? COR_TEXTO : COR_DESTAQUE;

    // Caractere que a fonte não desenha sai (emoji, seta): o PDF não pode quebrar por um ícone.
    const fk = normal.embedder?.font;
    const desenhavel = new Map();
    const limpo = (s) => [...semLembretes(s)].filter((c) => {
        if (!desenhavel.has(c)) {
            let ok;
            if (fk?.hasGlyphForCodePoint) ok = /\s/.test(c) || fk.hasGlyphForCodePoint(c.codePointAt(0));
            else { try { normal.encodeText(c); ok = true; } catch { ok = false; } }
            desenhavel.set(c, ok);
        }
        return desenhavel.get(c);
    }).join('');

    const largura = A4[0] - MARGEM * 2;
    const util = A4[1] - MARGEM * 2;
    // Só medindo: a página existe (para contar), mas nada é desenhado.
    const novaPagina = () => {
        const p = doc.addPage(A4);
        if (!desenhar) p.drawText = p.drawLine = p.drawRectangle = () => {};
        return p;
    };
    let pagina = novaPagina();
    let y = A4[1] - MARGEM;
    const espaco = (h) => {
        if (y - h < MARGEM) { pagina = novaPagina(); y = A4[1] - MARGEM; }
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
            x += larg(p.f, p.t, tamanho);
        }
    };
    const link = (url, x, largLink, tamanho) => {
        if (!desenhar) return;
        const annot = doc.context.obj({
            Type: 'Annot', Subtype: 'Link', Rect: [x, y - tamanho - 2, x + largLink, y + 1], Border: [0, 0, 0],
            A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
        });
        pagina.node.addAnnot(doc.context.register(annot));
    };

    // Parágrafo (com trechos em negrito), alinhado à esquerda ou centralizado.
    const escrever = (trechos, { tamanho = 10, cor = COR_TEXTO, recuo = 0, depois = 2, centro = false } = {}) => {
        tamanho = S(tamanho);
        const tr = (Array.isArray(trechos) ? trechos : [{ t: trechos, f: normal }])
            .map((p) => ({ t: (/^\s/.test(p.t ?? '') ? ' ' : '') + limpo(p.t), f: p.f || normal })).filter((p) => p.t.trim());
        if (!tr.length) return;
        for (const linha of quebrarRico(tr, tamanho, largura - recuo)) {
            espaco(tamanho * ENTRE);
            const x = centro ? MARGEM + (largura - larguraRica(linha, tamanho)) / 2 : MARGEM + recuo;
            desenharLinha(linha, x, tamanho, cor);
            y -= tamanho * ENTRE;
        }
        y -= G(depois);
    };
    // Item com marcador e recuo pendurado: a segunda linha começa embaixo do texto, não do "•".
    const item = (texto) => {
        const t = limpo(texto);
        if (!t) return;
        const tam = S(10), entre = tam * ENTRE;
        const linhas = quebrar(t, normal, tam, largura - S(12));
        linhas.forEach((l, i) => {
            espaco(entre);
            if (i === 0) pagina.drawText('•', { x: MARGEM + S(2), y: y - tam, size: tam, font: normal, color: COR_TEXTO });
            pagina.drawText(l, { x: MARGEM + S(12), y: y - tam, size: tam, font: normal, color: COR_TEXTO });
            y -= entre;
        });
        y -= G(1.5);
    };
    const itens = (lista) => { for (const i of lista || []) item(i); };
    const secao = (titulo) => {
        espaco(S(46));
        y -= G(9);
        const tam = S(9.5);
        if (layout === 'executivo') {
            const alto = tam * ENTRE + G(5);
            pagina.drawRectangle({ x: MARGEM, y: y - alto, width: largura, height: alto, color: COR_FAIXA });
            y -= G(2.5);
            escrever([{ t: titulo.toUpperCase(), f: negrito }], { tamanho: 9.5, cor: COR_DESTAQUE, recuo: 6, depois: 0 });
            y -= G(2.5) + G(6);
            return;
        }
        escrever([{ t: titulo.toUpperCase(), f: negrito }], { tamanho: layout === 'moderno' ? 10.5 : 9.5, cor: estilo.cor === 'grafite' ? COR_TITULO : COR_DESTAQUE, depois: 0 });
        y -= G(1);
        const corLinha = layout === 'moderno' ? COR_DESTAQUE : COR_LINHA;
        pagina.drawLine({ start: { x: MARGEM, y }, end: { x: A4[0] - MARGEM, y }, thickness: layout === 'moderno' ? 0.9 : 0.5, color: corLinha });
        y -= G(7);
    };
    // "Cargo · Empresa" à esquerda e o período à direita, na mesma linha (como no currículo original).
    const cabecalho = (principal, secundario, periodo) => {
        const tam = S(10.5), tamP = S(9);
        const esq = [{ t: limpo(principal), f: negrito }, ...(limpo(secundario) ? [{ t: `  ·  ${limpo(secundario)}`, f: normal }] : [])].filter((p) => p.t);
        const per = limpo(periodo);
        const largPer = per ? larg(normal, per, tamP) : 0;
        const cabe = largura - largPer - S(14);
        const juntos = per && cabe > largura * 0.5;
        const linhas = esq.length ? quebrarRico(esq, tam, juntos ? cabe : largura) : [];
        espaco(tam * ENTRE * Math.max(1, linhas.length) + S(28));
        linhas.forEach((l, i) => {
            desenharLinha(l, MARGEM, tam, COR_TEXTO);
            if (i === 0 && juntos) {
                pagina.drawText(per, { x: A4[0] - MARGEM - largPer, y: y - tam + (tam - tamP) / 2, size: tamP, font: normal, color: COR_SUAVE });
            }
            y -= tam * ENTRE;
        });
        if (per && !juntos) escrever(per, { tamanho: 9, cor: COR_SUAVE, depois: 1 });
        y -= G(2);
    };

    // Cabeçalho: nome, cargo e contato (centralizados, menos no Moderno); email e links clicáveis.
    const centro = layout !== 'moderno';
    escrever([{ t: cv?.nome, f: negrito }], { tamanho: 19, centro, cor: corNome, depois: 3 });
    escrever(cv?.titulo, { tamanho: 11.5, cor: COR_SUAVE, centro, depois: 2 });
    const contato = limpo(cv?.contato);
    if (contato) {
        const tam = S(9.5), sep = '  •  ';
        const pedacos = contato.split(/\s*[•|·]\s*|\s{2,}|\s+-\s+/).map((p) => p.trim()).filter(Boolean);
        const linhas = [[]];
        for (const p of pedacos) {
            const atual = linhas[linhas.length - 1];
            const teste = [...atual, p].join(sep);
            if (atual.length && larg(normal, teste, tam) > largura) linhas.push([p]);
            else atual.push(p);
        }
        for (const l of linhas) {
            espaco(tam * 1.35);
            let x = centro ? MARGEM + (largura - larg(normal, l.join(sep), tam)) / 2 : MARGEM;
            l.forEach((p, i) => {
                const largP = larg(normal, p, tam);
                pagina.drawText(p, { x, y: y - tam, size: tam, font: normal, color: COR_SUAVE });
                const url = linkDoContato(p);
                if (url) link(url, x, largP, tam);
                x += largP;
                if (i < l.length - 1) {
                    pagina.drawText(sep, { x, y: y - tam, size: tam, font: normal, color: COR_SUAVE });
                    x += larg(normal, sep, tam);
                }
            });
            y -= tam * 1.35;
        }
    }
    y -= G(4);

    const SECAO = {
        resumo: () => { if (limpo(cv?.resumoProfissional)) { secao(R.resumo); escrever(cv.resumoProfissional); } },
        habilidades: () => {
            if (!cv?.habilidades?.length) return;
            secao(R.habilidades);
            for (const h of cv.habilidades) {
                escrever(limpo(h.categoria) ? [{ t: `${h.categoria}:`, f: negrito }, { t: ` ${h.itens}`, f: normal }] : h.itens, { depois: 3 });
            }
        },
        experiencia: () => {
            if (!cv?.experiencias?.length) return;
            secao(R.experiencia);
            for (const e of cv.experiencias) {
                cabecalho(e.cargo, e.empresa, e.periodo);
                itens(e.atividades);
                if (limpo(e.tecnologias)) escrever(`${R.tecnologias}: ${e.tecnologias}`, { tamanho: 9, cor: COR_SUAVE });
                y -= G(6);
            }
        },
        projetos: () => {
            if (!cv?.projetos?.length) return;
            secao(R.projetos);
            for (const p of cv.projetos) {
                cabecalho(p.nome, '', '');
                itens(p.descricao);
                if (limpo(p.stack)) escrever(`${R.stack}: ${p.stack}`, { tamanho: 9, cor: COR_SUAVE });
                y -= G(6);
            }
        },
        formacao: () => {
            if (!cv?.formacao?.length) return;
            secao(R.formacao);
            for (const f of cv.formacao) cabecalho(f.curso, f.instituicao, f.periodo);
        },
        certificacoes: () => { if (cv?.certificacoes?.length) { secao(R.certificacoes); itens(cv.certificacoes); } },
        idiomas: () => {
            if (!cv?.idiomas?.length) return;
            secao(R.idiomas);
            escrever(cv.idiomas.flatMap((i, n) => [
                ...(n ? [{ t: '   •   ', f: normal }] : []),
                { t: limpo(i.idioma) + (limpo(i.nivel) ? ':' : ''), f: negrito },
                ...(limpo(i.nivel) ? [{ t: ` ${i.nivel}`, f: normal }] : []),
            ]));
        },
    };
    for (const s of estilo.ordem) if (!estilo.ocultas.includes(s)) SECAO[s]?.();

    const paginas = doc.getPageCount();
    const usoUltima = (A4[1] - MARGEM - y) / util;
    return { buffer: desenhar ? Buffer.from(await doc.save()) : null, paginas, usoUltima };
}


/** Nome do anexo: "Curriculo - Fulano de Tal.pdf", só com caractere seguro em nome de arquivo. */
export function nomeDoAnexo(nome) {
    const base = semLembretes(nome).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w .-]/g, '').replace(/\s+/g, ' ').trim();
    return `Curriculo${base ? ` - ${base}` : ''}.pdf`;
}
