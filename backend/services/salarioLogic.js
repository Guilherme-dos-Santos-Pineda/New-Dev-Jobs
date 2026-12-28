// =========================
// Salário da vaga: regra pura (28/12/2026)
// =========================
// O perfil guardava o salário mínimo e nada o lia: 47 de 361 pessoas preencheram um
// filtro que não filtrava. Quem mostrou foi um usuário, ao perguntar se dava para ver
// só as vagas com salário divulgado.
//
// Só ~14% das vagas dizem o salário. Por isso a regra ERRA PARA O LADO DE MOSTRAR:
// vaga sem salário, em outra moeda ou com valor que não dá para comparar continua no
// feed, a não ser que a pessoa peça "só com salário divulgado" (StrictSalary).
//
// Lê primeiro o campo `Salary` (extraído do post pela IA) e, sem valor nele, os
// trechos do post que anunciam salário. Benefício (vale, PLR, ajuda de custo) não é
// salário: metade dos posts com "R$" e sem `Salary` só citava o vale-refeição.

const MOEDA = String.raw`(?:R\$|BRL|US\$|USD|EUR|GBP|CAD|INR|A\$|C\$|€|£|₹|\$)`;
const NUMERO = String.raw`\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const MIL = String.raw`(?:\s?mil\b|\s?k\b)`;
// Um valor: moeda antes ou depois, e "mil"/"k".
const VALOR = new RegExp(String.raw`(${MOEDA})?\s?(?<![\d.,])(${NUMERO})(?![\d%])(${MIL})?\s?(${MOEDA}(?!\s?\d)|reais\b)?`, 'gi');

const REAL = /^(R\$|BRL|reais)$/i;

// Antes do valor: o que vem depois disto não é salário.
const BENEFICIO_ANTES = /\b(vale|v\.?[rat]|vr\/va|va\/vr|aux[ií]lio|ticket|cart[ãa]o|cesta|plr|b[ôo]nus|bonifica[çc][ãa]o|benef[ií]cios?|insalubridade|periculosidade|comiss\S*|vari[áa]ve(?:l|is)|ajuda de custo|di[áa]rias?|plano|conv[êe]nio|seguro|pr[êe]mios?|premia[çc]\S*|indique|indica[çc][ãa]o|ganhe|desconto|adicional|transporte|refei[çc][ãa]o|alimenta[çc][ãa]o|gratifica[çc][ãa]o|assiduidade|reembolso|voucher|cr[ée]dito|taxa|faturamento|bonus|allowance|equity|signing)\b/i;
// Logo depois: "R$ 200,00 de vale-transporte", "R$ 420 (cartão flexível)".
const BENEFICIO_DEPOIS = /^[\s,]*(?:\/\s?\w+|por \w+|mensais|ao dia|em m[ée]dia)?[\s,]*(?:de|do|em|no|na|\(|-)\s*(?:adicional|aux|vale|v[rat]\b|cart[ãa]o|cesta|plr|b[ôo]nus|benef|insalubr|pericul|comiss|vari[áa]vel|ajuda|ticket|pr[êe]mi|difícil)/i;

const POR_HORA = /^[\s)]*(?:\(?(?:usd|brl|pj|clt)\)?\s*)?(?:\/|por|a|per|an)?\s*(?:h\b|hrs?\b|horas?\b|hours?\b)/i;
const POR_DIA = /^[\s)]*(?:\/|por|ao|a|per)\s*(?:dia|di[áa]ria|day)\b/i;
const POR_SEMANA = /^[\s)]*(?:\/|por|per)\s*(?:semana|week)\b/i;
const POR_ANO = /^[\s)]*(?:brutos?\s*)?(?:(?:\/|por|ao|per|a)\s*(?:ano|year|yr|annum)\b|anua(?:l|is)\b|yearly\b|annual)/i;
// Não é valor de mês e não dá para converter.
const POR_TAREFA = /^[\s)]*(?:\/|por|no|per)\s*(?:epis[óo]dio|projeto|aula|plant[ãa]o|total|pe[çc]a|entrega|visita|m[²2]|rt\b|project|post)/i;

// Mês cheio, a conta mais generosa: na dúvida a vaga fica.
const FATOR = { hora: 220, dia: 22, semana: 4.4, ano: 1 / 12, mes: 1 };
const SEM_TETO = /(?:a partir d[eo]|acima d[eo]|m[ií]nimo de|desde|starting at|from)\s*$/i;

/** "3.500,00", "3,500.00", "3500", "7,5" → número. */
export function lerNumero(texto) {
    const s = String(texto);
    const milhar = /^\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?$/.test(s);
    if (!milhar) return Number(s.replace(',', '.'));
    const [, inteiro, centavos] = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(s);
    return Number(`${inteiro.replace(/[.,]/g, '')}.${centavos || 0}`);
}

const periodoDe = (resto) => (POR_TAREFA.test(resto) ? 'tarefa' : POR_HORA.test(resto) ? 'hora' : POR_DIA.test(resto) ? 'dia'
    : POR_SEMANA.test(resto) ? 'semana' : POR_ANO.test(resto) ? 'ano' : 'mes');

/** Os valores de salário de um trecho. `exigeMoeda`: no post, número solto não conta. */
function valoresDe(trecho, exigeMoeda) {
    const achados = [];
    // "+", ";" e quebra de linha separam o salário dos benefícios.
    for (const parte of trecho.split(/[+;|\n•]/)) {
        let fim = 0;
        const doTrecho = [];
        for (const m of parte.matchAll(VALOR)) {
            const [inteiro, antes, numero, mil, depois] = m;
            const pos = m.index;
            const entre = parte.slice(fim, pos);
            const resto = parte.slice(pos + inteiro.length);
            const faixa = doTrecho.length && /^\s*(?:brutos|mensais|reais)?\s*(?:a|at[ée]|e|to|-|–|—|~)?\s*(?:usd|r\$)?\s*$/i.test(entre) ? doTrecho.at(-1) : null;
            const moeda = antes || depois || faixa?.moeda || null;
            // "2300" e "1.621,00" sem moeda valem no campo Salary; "20h", "2 salários" e o ano, não.
            const solto = !moeda && !mil;
            if (solto && (exigeMoeda || !/^(?:\d{1,3}\.\d{3}(?:,\d\d)?|\d{4,5}(?:,\d\d)?)$/.test(numero) || /^20[23]\d$/.test(numero))) {
                // "7-8k": o primeiro número só faz sentido com o "k" do segundo.
                const par = /^\s*(?:-|–|a|até|e)?\s*(?:R\$|US\$|\$)?\s*\d+(?:[.,]\d+)?\s?(?:k\b|mil\b)/i.test(resto);
                if (!par || exigeMoeda) continue;
            }
            fim = pos + inteiro.length;
            if (BENEFICIO_ANTES.test(entre.replace(/bolsa[\s-]*aux[ií]lio/gi, 'bolsa')) || BENEFICIO_DEPOIS.test(resto)) continue;
            if (/^\s*(?:milh|bilh|mi\b|bi\b|million|billion|m\b|\+?\s*clientes)/i.test(resto)) continue; // "R$ 800 milhões transacionados"
            if (/^\s*(?:sal[áa]rios?|horas?\s+(?:semanais|mensais))/i.test(resto) && !antes) continue;
            const puxaMil = !mil && lerNumero(numero) < 100 && /^\s*(?:-|–|a|até|e|to)?\s*(?:R\$|US\$|\$)?\s*\d+(?:[.,]\d+)?\s?(?:k\b|mil\b)/i.test(resto);
            const periodo = periodoDe(resto);
            const v = {
                moeda, bruto: lerNumero(numero) * (mil || puxaMil ? 1000 : 1), periodo,
                semTeto: SEM_TETO.test(entre), ini: pos, fim, texto: parte,
            };
            if (faixa && faixa.periodo === 'mes') faixa.periodo = periodo; // "R$ 90 a R$ 100/hora"
            if (faixa && !faixa.moeda) faixa.moeda = moeda;
            doTrecho.push(v);
        }
        achados.push(...doTrecho);
    }
    // "R$ 160,00" sem período não é salário de mês, e não sabemos do que é.
    return achados.filter((v) => v.bruto > 0 && (v.periodo !== 'mes' || v.bruto >= 500 || (v.moeda && !REAL.test(v.moeda))));
}

const ANUNCIA = /(?:sal[áa]rio|remunera[çc][ãa]o|bolsa(?:[\s-]*aux[ií]lio)?|faixa salarial|vencimentos?|💰|💵|💲|🤑|\b(?:CLT|PJ)\b|salary|compensation|pay(?: rate| range)?\b|\brate\b)/gi;

/** Os trechos do post que anunciam o salário: do rótulo até 90 caracteres, no máximo uma quebra de linha. */
function trechosDoPost(post) {
    const saida = [];
    let ate = -1;
    for (const m of post.matchAll(ANUNCIA)) {
        if (m.index < ate) continue;
        const trecho = post.slice(m.index + m[0].length, m.index + m[0].length + 90);
        const linhas = trecho.split('\n');
        // "Salário:\nR$ 5.000": o valor está na linha de baixo.
        const util = /\d/.test(linhas[0]) || linhas[0].replace(/[\s:*-]/g, '').length > 3 ? linhas[0] : linhas.slice(0, 3).join(' ');
        if (!new RegExp(MOEDA, 'i').test(util)) continue;
        // Frase nova é outro assunto; o ponto de milhar não encerra.
        saida.push(util.split(/[.!?]\s+(?=[A-ZÀ-Ú])/)[0]);
        ate = m.index + m[0].length + util.length;
    }
    return saida;
}

// Fora do Brasil a IA traz "₹12–18 LPA", "AED 7,000", "NGN 500,000": divulga o
// salário, mas não dá para comparar com reais.
const DE_FORA = /\d\s?(?:[Ll][Pp][AaMm]|CTC|[Kk])\b|[$€£₹]\s?\d|(?:[A-Z]{3}|[₦₱₨₺₽₴N])\s?\d[\d.,\s]{2,}|\d[\d.,\s]{2,}\s?[A-Z]{3}\b|\d{2,3}[.,\s]\d{3}/;

const guardado = new WeakMap(); // a vaga do feed é o mesmo objeto a cada consulta

/**
 * O salário que a vaga divulga, ou null.
 * `maxMes`: o maior valor em reais por mês, ou null se não dá para comparar (outra
 * moeda, por projeto). Infinity em "a partir de".
 *
 * @returns {{ texto: string, maxMes: number|null } | null}
 */
export function salarioDaVaga(job) {
    if (!job || typeof job !== 'object') return null;
    if (guardado.has(job)) return guardado.get(job);
    const campo = String(job.Salary || '').normalize('NFKC');
    let valores = valoresDe(campo, false);
    let texto = valores.length ? campo.replace(/\s+/g, ' ').trim() : '';
    if (!valores.length) {
        for (const trecho of trechosDoPost(String(job.Description || '').normalize('NFKC'))) {
            const doTrecho = valoresDe(trecho, true);
            if (!doTrecho.length) continue;
            valores.push(...doTrecho);
            const [a, b] = [doTrecho[0], doTrecho.at(-1)];
            if (!texto) texto = (a.texto === b.texto ? a.texto.slice(a.ini, b.fim) : a.texto.slice(a.ini, a.fim)).trim();
        }
    }
    let r = null;
    // O texto vai para a tela: sem email, link ou telefone, que viriam do post.
    if (/@|https?:|www\.|lnkd|\(\d\d\)\s?\d/.test(texto)) texto = valores.map((v) => v.texto.slice(v.ini, v.fim).trim()).slice(0, 2).join(' / ');
    if (!valores.length && job.IsBR === false && DE_FORA.test(campo) && !BENEFICIO_ANTES.test(campo)) {
        r = { texto: campo.replace(/\s+/g, ' ').trim().slice(0, 90), maxMes: null };
        if (/@|https?:|www\./.test(r.texto)) r = null;
    } else if (valores.length) {
        // Um valor em outra moeda no meio: comparar só a parte em reais esconderia vaga boa.
        const emReal = valores.every((v) => (v.moeda ? REAL.test(v.moeda) : job.IsBR !== false));
        const comparaveis = valores.filter((v) => v.periodo !== 'tarefa');
        const maxMes = emReal && comparaveis.length
            ? Math.max(...comparaveis.map((v) => (v.semTeto ? Infinity : v.bruto * FATOR[v.periodo])))
            : null;
        r = { texto: texto.length > 90 ? `${texto.slice(0, 87).trimEnd()}...` : texto, maxMes };
    }
    guardado.set(job, r);
    return r;
}

/** O salário corta esta vaga para esta pessoa? */
export function foraDoSalario(job, perfil) {
    const minimo = Number(perfil?.SalaryMin) || 0;
    if (minimo <= 0 && !perfil?.StrictSalary) return false;
    const salario = salarioDaVaga(job);
    if (!salario) return !!perfil.StrictSalary;
    return minimo > 0 && salario.maxMes != null && salario.maxMes < minimo;
}
