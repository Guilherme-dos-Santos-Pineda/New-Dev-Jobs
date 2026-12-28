// =========================
// Análise e reescrita do currículo: a parte PURA (sem SQL nem rede), testável.
// =========================
// O prompt veio do Reprova CV (projeto do dono, Gemini 3 Flash), cujo resultado
// ele considera excelente: toda dica cita algo DAQUELE currículo e a resposta é
// um JSON com o currículo inteiro reescrito em campos. Duas mudanças ao trazer:
//   1. Lá o prompt pedia "adicione métricas quando possível". Aqui o currículo vai
//      para recrutador de verdade, então a IA NÃO inventa número, empresa, data,
//      cargo nem certificação. Onde caberia um número que a pessoa não deu, entra
//      um lembrete entre colchetes ("[quantos usuários?]") para ela preencher.
//   2. As palavras-chave vêm das vagas do feed da pessoa, não do palpite da IA.

// A análise fica GRÁTIS (decisão do dono, 11/11/2026): 2 por pessoa. O plano pago
// vai vender as versões por área, não a análise. Era 3 "durante o teste, depois
// só no pago". O valor que vale é o do Admin › Currículo IA; este é o padrão.
import { conferirFatos } from './conferirFatos.js';
export { conferirFatos };

export const LIMITE_ANALISES = 2;
export const MAX_TEXTO_CV = 15000;
export const MIN_TEXTO_CV = 200;
// "Imprimir em PDF" do Windows pode transformar cada letra em desenho: na tela parece
// normal, mas não há texto (caso real, 28/12/2026). Diz a causa e o conserto.
export const AVISO_PDF_SEM_TEXTO = 'Não conseguimos ler o seu PDF: as letras viraram imagem, e nem a IA entendeu. Isso acontece com "Imprimir em PDF" ou currículo escaneado. Abra o arquivo original (Word, Google Docs ou Canva), use "Baixar" ou "Salvar como PDF" e anexe de novo em Meu perfil.';

const AREA_LEGIVEL = {
    frontend: 'front-end', backend: 'back-end', fullstack: 'full stack', dev: 'desenvolvimento de software',
    mobile: 'mobile', data: 'dados', devops: 'DevOps, infraestrutura e segurança', qa: 'QA e testes',
    design: 'design UX/UI', po: 'produto e projetos', suporte: 'suporte de TI', erp: 'ERP/SAP',
    adm: 'administrativo', financeiro: 'financeiro e contábil', rh: 'RH e recrutamento', engenharia: 'engenharia, indústria e manutenção', vendas: 'vendas', marketing: 'marketing', operacoes: 'operações e logística', compras: 'compras e suprimentos', juridico: 'jurídico',
    lideranca: 'liderança e gestão', lideranca_ti: 'liderança em tecnologia',
};
const NIVEL_LEGIVEL = { estagio: 'estágio', junior: 'júnior', pleno: 'pleno', senior: 'sênior', lead: 'liderança' };

const lista = (v) => {
    if (Array.isArray(v)) return v;
    try { const p = JSON.parse(v || '[]'); return Array.isArray(p) ? p : []; } catch { return []; }
};

/** As skills que mais aparecem nas vagas do feed da pessoa: é o que o ATS dela vai procurar. */
export function palavrasDoFeed(matches, limite = 15) {
    const conta = new Map();
    for (const m of matches || []) {
        const daVaga = new Map((m.skills || []).map((x) => String(x).trim()).filter(Boolean).map((s) => [s.toLowerCase(), s]));
        for (const [k, s] of daVaga) {
            const atual = conta.get(k) || { palavra: s, n: 0 };
            atual.n += 1;
            conta.set(k, atual);
        }
    }
    return [...conta.values()].sort((a, b) => b.n - a.n || a.palavra.localeCompare(b.palavra))
        .slice(0, limite).map((x) => x.palavra);
}

export const SISTEMA = `Você é um consultor de carreira sênior, especialista em recrutamento de tecnologia no Brasil. Analise o currículo fornecido e produza uma análise PROFUNDA, ESPECÍFICA e PERSONALIZADA. Depois, REESCREVA o currículo completo com linguagem profissional e otimizada para sistemas de triagem (ATS).

REGRAS IMPORTANTES:
- NUNCA dê dicas genéricas como "use verbos de ação" ou "mantenha em uma página". Isso é óbvio demais.
- Cada dica DEVE citar algo ESPECÍFICO deste currículo (empresa, cargo, projeto, tecnologia, período).
- Seja direto, honesto e construtivo.
- Na reescrita, use verbos de ação fortes e deixe claro o impacto de cada experiência.

PROIBIDO INVENTAR (este currículo será enviado a recrutadores reais):
- NUNCA invente empresa, cargo, data, curso, certificação, tecnologia, número ou resultado que não esteja no texto.
- Métrica só se o número estiver no currículo. Onde um número ajudaria e a pessoa não deu, escreva um lembrete entre colchetes para ela preencher, por exemplo "[quantos usuários?]" ou "[em quanto tempo?]".
- Contato: copie exatamente o que está no currículo. Se faltar, deixe vazio.
- Cidade, datas, anos e períodos: copie exatamente do currículo. NUNCA deduza a cidade (pelo DDD, pela empresa ou pela faculdade) nem o ano de início ou de conclusão. Se não estiver escrito, deixe sem.
- Palavra-chave que a pessoa não demonstra no texto NÃO entra nas habilidades: fica só na lista de palavras-chave, como sugestão do que estudar ou mostrar.

Escreva no mesmo idioma do currículo original.

Responda APENAS com JSON válido, neste formato:
{
  "scoreEmpregabilidade": número de 0 a 100,
  "resumoExecutivo": "2 a 3 frases sobre como este currículo se sai hoje",
  "comparacaoMercado": "como este perfil se compara a quem disputa as mesmas vagas",
  "pontosFortes": ["..."],
  "pontosFracos": ["..."],
  "dicas": ["dica específica e acionável"],
  "palavrasChaveATS": ["..."],
  "curriculoReescrito": {
    "nome": "...", "titulo": "cargo que a pessoa busca", "contato": "...", "resumoProfissional": "...",
    "habilidades": [{ "categoria": "...", "itens": "..." }],
    "experiencias": [{ "cargo": "...", "empresa": "...", "periodo": "...", "atividades": ["..."], "tecnologias": "..." }],
    "projetos": [{ "nome": "...", "descricao": ["..."], "stack": "..." }],
    "formacao": [{ "curso": "...", "instituicao": "...", "periodo": "..." }],
    "certificacoes": ["..."],
    "idiomas": [{ "idioma": "...", "nivel": "..." }]
  }
}`;

/** A mensagem do usuário: o currículo e o que a pessoa procura. */
/** A data de hoje, para a IA não "corrigir" ano recente que ela acha que é futuro. */
export function avisoDeData(agora = new Date()) {
    const ano = agora.getUTCFullYear();
    return `Hoje é ${agora.toISOString().slice(0, 10)}. Anos até ${ano} (e previsões de conclusão depois dele) são reais: copie todo ano e todo período EXATAMENTE como estão no currículo, nunca troque um ano por outro.`;
}

export function mensagemDoUsuario(textoCv, perfil = {}, palavras = [], agora = new Date()) {
    const areas = lista(perfil.Areas).map((a) => AREA_LEGIVEL[a] || a);
    const niveis = lista(perfil.Levels).map((n) => NIVEL_LEGIVEL[n] || n);
    const contexto = [
        areas.length && `Área que a pessoa procura: ${areas.join(', ')}.`,
        niveis.length && `Nível que procura: ${niveis.join(', ')}.`,
        palavras.length && `Palavras-chave que mais aparecem nas vagas que a pessoa recebe: ${palavras.join(', ')}.`,
    ].filter(Boolean).join('\n');
    return `${avisoDeData(agora)}\n\n${contexto ? `${contexto}\n\n` : ''}Analise este currículo em profundidade e reescreva-o completo:\n\n${String(textoCv).slice(0, MAX_TEXTO_CV)}`;
}

const texto = (v, max = 2000) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, max));
const textos = (v, maxItens = 12, max = 600) => (Array.isArray(v) ? v.map((x) => texto(x, max)).filter(Boolean).slice(0, maxItens) : []);
const objetos = (v, campos, maxItens = 15) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').slice(0, maxItens).map((x) => {
    const o = {};
    for (const [c, tipo] of Object.entries(campos)) o[c] = tipo === 'lista' ? textos(x[c], 12, 600) : texto(x[c], 400);
    return o;
}) : []);

/**
 * O currículo no formato que a tela e o PDF entendem, com os tamanhos cortados.
 * Serve à resposta da IA e à edição da pessoa (Editar, 25/11/2026). Na edição,
 * item que ficou vazio sai (`semVazios`): a pessoa apagou o texto, não quer a linha.
 */
export function formaDoCurriculo(cv, { semVazios = false } = {}) {
    const c = cv && typeof cv === 'object' && !Array.isArray(cv) ? cv : {};
    const lista = (v, campos, max) => {
        const itens = objetos(v, campos, max);
        return semVazios ? itens.filter((o) => Object.values(o).some((x) => (Array.isArray(x) ? x.length : x))) : itens;
    };
    return {
        nome: texto(c.nome, 120), titulo: texto(c.titulo, 160), contato: texto(c.contato, 400),
        resumoProfissional: texto(c.resumoProfissional, 1500),
        habilidades: lista(c.habilidades, { categoria: 't', itens: 't' }),
        experiencias: lista(c.experiencias, { cargo: 't', empresa: 't', periodo: 't', atividades: 'lista', tecnologias: 't' }),
        projetos: lista(c.projetos, { nome: 't', descricao: 'lista', stack: 't' }),
        formacao: lista(c.formacao, { curso: 't', instituicao: 't', periodo: 't' }),
        certificacoes: textos(c.certificacoes, 15, 200),
        idiomas: lista(c.idiomas, { idioma: 't', nivel: 't' }, 8),
    };
}

/** Sem resumo, experiência nem formação não é currículo: a IA falhou ou a pessoa apagou tudo. */
export const curriculoTemConteudo = (cv) => Boolean(cv?.resumoProfissional || cv?.experiencias?.length || cv?.formacao?.length);

const semAcento = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Lê a resposta da IA: tolera texto em volta, corta tamanhos e marca quais palavras-chave a pessoa já tem. */
export function lerResposta(conteudo, textoCv = '') {
    const bruto = String(conteudo || '');
    const achado = bruto.match(/\{[\s\S]*\}/);
    if (!achado) return null;
    let p;
    try { p = JSON.parse(achado[0]); } catch {
        try { p = JSON.parse(achado[0].replace(/[\u0000-\u001F\u007F]/g, ' ')); } catch { return null; }
    }
    const reescrito = formaDoCurriculo(p.curriculoReescrito);
    if (!curriculoTemConteudo(reescrito)) return null;

    const original = semAcento(textoCv);
    const score = Math.round(Number(p.scoreEmpregabilidade));
    return {
        score: Number.isFinite(score) ? Math.min(100, Math.max(0, score)) : null,
        resumoExecutivo: texto(p.resumoExecutivo, 1000),
        comparacaoMercado: texto(p.comparacaoMercado, 1000),
        pontosFortes: textos(p.pontosFortes, 8),
        pontosFracos: textos(p.pontosFracos, 8),
        dicas: textos(p.dicas, 10),
        // "Já tem" é conferido no texto ORIGINAL, não no reescrito: é o que o ATS lê hoje.
        palavrasChave: textos(p.palavrasChaveATS, 20, 60).map((palavra) => ({ palavra, temNoCurriculo: original.includes(semAcento(palavra)) })),
        // A IA não pode pôr no currículo ano, cidade ou contato que a pessoa não escreveu.
        curriculo: textoCv ? conferirFatos(reescrito, textoCv) : reescrito,
    };
}

/**
 * Quantas análises a pessoa ainda pode fazer. Admin não tem limite.
 * `limite` vem do controle do admin (padrão LIMITE_ANALISES) e `extras` são as
 * análises a mais que o admin deu àquela pessoa. Bloqueado = zero.
 */
export function analisesRestantes(usadas, { admin = false, limite = LIMITE_ANALISES, extras = 0, bloqueado = false } = {}) {
    if (admin) return Infinity;
    if (bloqueado) return 0;
    return Math.max(0, (Number(limite) || 0) + (Number(extras) || 0) - (Number(usadas) || 0));
}

export const LIMITE_MAXIMO = 50;
export const EXTRAS_MAXIMO = 50;

/**
 * O controle global gravado em AppSettings('analiseCv'). Valor ausente ou torto
 * vale o padrão (ligada, LIMITE_ANALISES): a tabela pode nem existir ainda.
 */
export function lerControle(valor) {
    const v = valor && typeof valor === 'object' ? valor : {};
    const limite = Number.isInteger(v.limite) ? Math.min(LIMITE_MAXIMO, Math.max(0, v.limite)) : LIMITE_ANALISES;
    // versoesAtivas: a aba "Um currículo por tipo de vaga" e o envio com IA (cvVersoes.js).
    // Chave separada da análise: o dono quer desligar uma sem a outra (11/11/2026).
    return { ativa: v.ativa !== false, limite, versoesAtivas: v.versoesAtivas !== false };
}

/**
 * Quem pode ver e usar a ferramenta. Desligada vale para todos MENOS o admin:
 * o dono precisa testar uma mudança de prompt antes de religar para os outros.
 * O bloqueio individual não pega admin pelo mesmo motivo.
 */
export function acessoLiberado({ ativa = true, bloqueado = false, admin = false } = {}) {
    if (admin) return true;
    return ativa && !bloqueado;
}

