// =========================
// Email com IA (plano "Automático + IA", 08/12/2026): regra pura, sem rede nem banco
// =========================
// A IA NÃO reescreve o email: escreve UM parágrafo ligando o currículo da pessoa ao
// que a vaga pede, e ele entra no modelo da pessoa antes da despedida. Assim o
// cumprimento, a assinatura, o contato e os links continuam os do modelo, que a
// pessoa conhece, e o pior caso de uma resposta ruim é o email de sempre.
//
// O currículo vai para recrutador de verdade, então a regra é a mesma do Currículo
// IA: a IA não inventa. O prompt proíbe, e `validarParagrafo` recusa o que dá para
// conferir no texto: número que não está no currículo (anos, %, quantidades),
// email, link e lembrete entre colchetes.

export const PARAGRAFO_MIN = 120;
export const PARAGRAFO_MAX = 700;
export const CV_MAX = 7000;
export const VAGA_MAX = 3500;

export const SISTEMA_EMAIL_IA = `Você ajuda uma pessoa a se candidatar a vagas por email.
Recebe o currículo dela e o anúncio de UMA vaga. Escreva UM parágrafo curto (2 a 4 frases, até 500 caracteres) para o meio do email, dizendo por que a experiência dela combina com ESTA vaga.

Regras obrigatórias:
- Use SÓ fatos que estão escritos no currículo. Não invente número, ano, porcentagem, empresa, cargo, curso, certificação nem tecnologia.
- Cite de 1 a 3 pontos do currículo que respondem ao que a vaga pede. Se o currículo não tem nada do que a vaga pede, fale do que é mais próximo, sem fingir experiência.
- Primeira pessoa, tom profissional e direto, sem exagero ("apaixonado", "perfeito para a vaga").
- Sem cumprimento, sem despedida, sem assinatura, sem nome da pessoa: o resto do email já tem isso.
- Sem email, telefone, link, colchetes, listas, markdown ou travessão (—).
- Escreva no idioma pedido.

Responda só com JSON: {"paragrafo": "..."}`;

/** Texto do anúncio que vai para a IA: título, empresa e a descrição, cortada. */
export function textoDaVaga(job = {}) {
    return [
        job.JobTitle && `Cargo: ${job.JobTitle}`,
        job.Company && `Empresa: ${job.Company}`,
        job.Location && `Local: ${job.Location}`,
        String(job.Description || '').slice(0, VAGA_MAX),
    ].filter(Boolean).join('\n');
}

export function mensagemParaIa({ curriculo, job, lang = 'pt' }) {
    return [
        `Idioma do parágrafo: ${lang === 'en' ? 'inglês' : 'português do Brasil'}.`,
        '',
        '=== CURRÍCULO ===',
        String(curriculo || '').slice(0, CV_MAX),
        '',
        '=== VAGA ===',
        textoDaVaga(job),
    ].join('\n');
}

/** Tira o que quebraria o modelo ({variável}, *markdown*) e o travessão. */
export function limparParagrafo(p) {
    return String(p || '')
        .replace(/[{}*_`#]/g, '')
        .replace(/\s*[—–]\s*/g, ', ')
        .replace(/\s+/g, ' ')
        .trim();
}

const NUMERO = /\d+(?:[.,]\d+)*/g;

/**
 * O parágrafo pronto para entrar no email, ou null (aí vai o email de sempre).
 * Número que não aparece no currículo é invenção: "reduzi 40% do tempo" com um
 * currículo que não fala em 40 não vai ao recrutador.
 */
export function validarParagrafo(bruto, { curriculo = '' } = {}) {
    const p = limparParagrafo(bruto);
    if (p.length < PARAGRAFO_MIN || p.length > PARAGRAFO_MAX) return null;
    if (/@|https?:\/\/|www\.|\[|\]/i.test(p)) return null;
    const cv = String(curriculo);
    for (const n of p.match(NUMERO) || []) {
        if (!cv.includes(n)) return null;
    }
    return p;
}

/** Lê a resposta da IA ({"paragrafo": "..."}), ou null. */
export function lerResposta(conteudo, contexto) {
    try {
        const j = JSON.parse(String(conteudo || '').trim());
        return validarParagrafo(j?.paragrafo, contexto);
    } catch { return null; }
}

// Parágrafo de despedida do modelo: o da IA entra logo antes dele.
const DESPEDIDA = /^\s*(atenciosamente|att\.?|abra[cç]os?|obrigad[oa]|agrade[cç]o|desde j[aá]|fico [àa] disposi|aguardo|cordialmente|um abra[cç]o|best( regards)?|kind regards|regards|sincerely|thank you|thanks|looking forward|i look forward|cheers)/i;

/**
 * O modelo da pessoa com o parágrafo da IA antes da despedida. Sem despedida
 * reconhecível, antes do último parágrafo (que costuma ser a assinatura). Modelo de
 * um parágrafo só: no fim.
 */
export function inserirParagrafo(body, paragrafo) {
    const partes = String(body || '').split(/\n{2,}/);
    if (!paragrafo) return body;
    if (partes.length < 2) return `${String(body || '').trim()}\n\n${paragrafo}`;
    let i = partes.findIndex((p, idx) => idx > 0 && DESPEDIDA.test(p));
    if (i < 0) i = partes.length - 1;
    partes.splice(i, 0, paragrafo);
    return partes.join('\n\n');
}

// Automático (R$ 10): a IA escreve até N emails por dia, só em vaga compatível
// (o mesmo corte do botão grande de Vagas). O envio das 9h manda a semana pelo
// melhor match primeiro, então as N com IA são as mais aderentes do dia.
// Automático + IA (R$ 29): `true`, todas.
export const MATCH_MINIMO_IA = 50;

export function iaNestaVaga({ limite, usadasHoje = 0, matchScore = 0 }) {
    if (limite === true) return true;
    const n = Number(limite) || 0;
    return n > 0 && usadasHoje < n && Number(matchScore) >= MATCH_MINIMO_IA;
}
