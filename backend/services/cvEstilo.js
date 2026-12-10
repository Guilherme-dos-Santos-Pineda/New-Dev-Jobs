import sql from '../lib/sql.js';
import { config } from '../config.js';
import { planOf } from '../config/plans.js';
import { curriculoEmPdf } from './cvPdf.js';
import {
    normalizarEstilo, opcoesDeEstilo, lerRespostaEstilo, descreverMudancas, usosHoje,
    SISTEMA_ESTILO, mensagemDeEstilo, LIMITE_PEDIDOS_DIA, PEDIDO_MAX, ESTILO_PADRAO,
} from './cvEstiloLogic.js';

// =========================
// Aparência do currículo da IA (só no "Automático + IA", 09/12/2026)
// =========================
// Regra pura em cvEstiloLogic.js. Guardado em Users.CvEstilo (migration 0035).
// O estilo vale para todo PDF que a IA monta: o sob medida (cvSobMedida.js) e as
// versões por tipo de vaga (cvVersoes.js). Plano vencido volta ao padrão, sem apagar.

const MODELO = process.env.CV_AI_MODEL || 'gpt-5.4-mini';

export class EstiloError extends Error {
    constructor(message, status = 400) { super(message); this.status = status; }
}

const hoje = () => new Date().toISOString().slice(0, 10);
const planoAtivo = (user) => !user?.PlanExpiresAt || new Date(user.PlanExpiresAt).getTime() > Date.now();

/** A pessoa pode mudar a aparência? Só no plano com `cvEstilo`, valendo. O admin vê a tela para testar. */
export function podeMudarEstilo(user, admin = false) {
    return admin || (!!planOf(user?.Plan).cvEstilo && planoAtivo(user));
}

/** O estilo que vai no PDF deste envio (null = o padrão). Só o PLANO liga, nunca o admin. */
export function estiloDoUsuario(user) {
    if (!podeMudarEstilo(user) || !user?.CvEstilo?.estilo) return null;
    return normalizarEstilo(user.CvEstilo.estilo);
}

async function guardado(userId) {
    const [u] = await sql`select "CvEstilo" from "Users" where "Id" = ${userId}`;
    return u?.CvEstilo || {};
}

/** A tela: estilo atual, opções e quantos pedidos à IA sobram hoje. */
export async function painelEstilo(user, admin = false) {
    const disponivel = podeMudarEstilo(user, admin);
    if (!disponivel) return { disponivel: false };
    const g = await guardado(user.Id);
    return {
        disponivel: true,
        estilo: normalizarEstilo(g.estilo),
        padrao: normalizarEstilo(ESTILO_PADRAO),
        opcoes: opcoesDeEstilo(),
        pedidos: { usados: usosHoje(g, hoje()), limite: LIMITE_PEDIDOS_DIA },
        iaLigada: !!config.ai?.providers?.openai?.configured,
    };
}

export async function salvarEstilo(user, estilo, admin = false) {
    if (!podeMudarEstilo(user, admin)) throw new EstiloError('A aparência do currículo faz parte do plano Automático + IA.', 402);
    const novo = normalizarEstilo(estilo);
    await sql`update "Users" set "CvEstilo" = coalesce("CvEstilo", '{}'::jsonb) || ${sql.json({ estilo: novo })} where "Id" = ${user.Id}`;
    return { estilo: novo };
}

async function chamarIa(mensagem) {
    const { apiKey, baseUrl } = config.ai.providers.openai;
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), 30_000);
    try {
        const r = await fetch(baseUrl, {
            method: 'POST', signal: controle.signal,
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: MODELO,
                messages: [{ role: 'system', content: SISTEMA_ESTILO }, { role: 'user', content: mensagem }],
                response_format: { type: 'json_object' }, reasoning_effort: 'low', max_completion_tokens: 1500,
            }),
        });
        const data = await r.json().catch(() => null);
        if (!r.ok) throw new Error(`OpenAI ${r.status}: ${String(data?.error?.message || '').slice(0, 160)}`);
        return data?.choices?.[0]?.message?.content || '';
    } finally {
        clearTimeout(timer);
    }
}

// Um pedido por vez por pessoa (dois cliques seguidos gastariam dois usos).
const emAndamento = new Set();

/**
 * Pedido em texto ("deixa mais compacto e azul"). Devolve o estilo sugerido, SEM
 * salvar: a pessoa vê a prévia e salva. Só gasta uso quando a IA entende.
 * O texto devolvido é montado por `descreverMudancas`, nunca pela IA.
 */
export async function pedirAjuste(user, { pedido, estilo }, admin = false) {
    if (!podeMudarEstilo(user, admin)) throw new EstiloError('A aparência do currículo faz parte do plano Automático + IA.', 402);
    if (!config.ai?.providers?.openai?.configured) throw new EstiloError('A IA não está disponível agora.', 503);
    const texto = String(pedido || '').trim();
    if (texto.length < 3) throw new EstiloError('Escreva o que quer mudar.');
    if (texto.length > PEDIDO_MAX) throw new EstiloError(`Use até ${PEDIDO_MAX} caracteres.`);
    if (emAndamento.has(user.Id)) throw new EstiloError('Espere o pedido anterior terminar.', 429);

    emAndamento.add(user.Id);
    try {
        const g = await guardado(user.Id);
        const usados = usosHoje(g, hoje());
        if (usados >= LIMITE_PEDIDOS_DIA) {
            throw new EstiloError(`Você já fez os ${LIMITE_PEDIDOS_DIA} pedidos de hoje. Amanhã tem mais, e os ajustes manuais continuam liberados.`, 429);
        }
        const atual = normalizarEstilo(estilo || g.estilo);
        let novo = null;
        try {
            novo = lerRespostaEstilo(await chamarIa(mensagemDeEstilo(atual, texto)), atual);
        } catch (e) {
            console.warn(`cv-estilo: IA falhou (${e.message})`);
            throw new EstiloError('A IA não respondeu agora. Tente de novo, o pedido não foi contado.', 502);
        }
        if (!novo) {
            return { entendeu: false, pedidos: { usados, limite: LIMITE_PEDIDOS_DIA } };
        }
        await sql`update "Users" set "CvEstilo" = coalesce("CvEstilo", '{}'::jsonb) || ${sql.json({ usos: { dia: hoje(), n: usados + 1 } })} where "Id" = ${user.Id}`;
        return { entendeu: true, estilo: novo, mudancas: descreverMudancas(atual, novo), pedidos: { usados: usados + 1, limite: LIMITE_PEDIDOS_DIA } };
    } finally {
        emAndamento.delete(user.Id);
    }
}

// Currículo de exemplo, para quem ainda não tem nenhum currículo da IA.
const EXEMPLO = {
    nome: 'Seu Nome', titulo: 'Desenvolvedor(a) Full Stack', contato: 'Cidade, UF • voce@email.com • linkedin.com/in/voce',
    resumoProfissional: 'Aqui entra o resumo do seu currículo. Esta é só uma prévia da aparência: o texto de verdade vem do currículo que você anexou em Meu perfil.',
    habilidades: [{ categoria: 'Linguagens', itens: 'JavaScript, TypeScript, Python, SQL' }, { categoria: 'Ferramentas', itens: 'React, Node.js, PostgreSQL, Docker, Git' }],
    experiencias: [
        { cargo: 'Desenvolvedor(a) Full Stack', empresa: 'Empresa A', periodo: '2023 – Atual', atividades: ['Uma conquista do seu trabalho, com o resultado que ela trouxe.', 'Outra atividade importante, com as tecnologias que você usou.'], tecnologias: 'React, Node.js, PostgreSQL' },
        { cargo: 'Desenvolvedor(a) Júnior', empresa: 'Empresa B', periodo: '2021 – 2023', atividades: ['O que você fez nessa empresa e o impacto que teve.'], tecnologias: 'JavaScript, SQL' },
    ],
    projetos: [{ nome: 'Projeto pessoal', descricao: ['O que o projeto faz e o que você construiu nele.'], stack: 'Next.js, Supabase' }],
    formacao: [{ curso: 'Análise e Desenvolvimento de Sistemas', instituicao: 'Faculdade', periodo: '2019 – 2021' }],
    certificacoes: [], idiomas: [{ idioma: 'Inglês', nivel: 'intermediário' }],
};

// A prévia é refeita a cada ajuste na tela: o currículo de base fica guardado 1 minuto.
const basePrevia = new Map();
async function curriculoParaPrevia(userId) {
    const g = basePrevia.get(userId);
    if (g && Date.now() - g.em < 60_000) return g.valor;
    const valor = await buscarCurriculoParaPrevia(userId);
    if (basePrevia.size > 500) basePrevia.clear();
    basePrevia.set(userId, { em: Date.now(), valor });
    return valor;
}

/** O currículo da IA mais recente da pessoa: versão aprovada, depois a reescrita da análise. */
async function buscarCurriculoParaPrevia(userId) {
    try {
        const [v] = await sql`select "Curriculo", "Lang" from "CvVersoes" where "UserId" = ${userId} and "Curriculo" is not null order by ("Status" = 'aprovada') desc, "Id" desc limit 1`;
        if (v?.Curriculo?.nome) return { cv: v.Curriculo, lang: v.Lang || 'pt', exemplo: false };
    } catch { /* sem a tabela: segue */ }
    try {
        const [a] = await sql`select "Result" from "CvAnalyses" where "UserId" = ${userId} and "Result" ? 'curriculo' order by "Id" desc limit 1`;
        if (a?.Result?.curriculo?.nome) return { cv: a.Result.curriculo, lang: 'pt', exemplo: false };
    } catch { /* sem a tabela: segue */ }
    return { cv: EXEMPLO, lang: 'pt', exemplo: true };
}

/** PDF de prévia com o estilo pedido (ainda não salvo). */
export async function previaEstilo(user, estilo, admin = false) {
    if (!podeMudarEstilo(user, admin)) throw new EstiloError('A aparência do currículo faz parte do plano Automático + IA.', 402);
    const { cv, lang, exemplo } = await curriculoParaPrevia(user.Id);
    return { buffer: await curriculoEmPdf(cv, { lang, estilo: normalizarEstilo(estilo) }), exemplo };
}
