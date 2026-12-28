import { config } from '../config.js';
import { planOf } from '../config/plans.js';
import { getCvBuffer } from '../lib/cvStorage.js';
import { criarCacheLimitado } from '../lib/cacheLimitado.js';
import { textoDoCurriculo } from './lerCv.js';
import sql from '../lib/sql.js';
import { SISTEMA_EMAIL_IA, mensagemParaIa, lerResposta, inserirParagrafo, iaNestaVaga } from './emailIaLogic.js';

// =========================
// Email com IA (plano "Automático + IA", 08/12/2026)
// =========================
// Um parágrafo por vaga, escrito pela IA a partir do currículo (regra em
// emailIaLogic.js). NUNCA derruba um envio: sem IA, resposta ruim, teto ou demora,
// vai o modelo de sempre. Custo medido no Currículo IA: ~US$ 0,005 por chamada.

const MODELO = process.env.EMAIL_IA_MODEL || process.env.CV_AI_MODEL || 'gpt-5.4-mini';
const TEMPO_MAXIMO_MS = 25_000;
// Tetos de gasto: o plano manda até 100 por dia, a prévia também chama a IA, e o
// retry do worker reaproveita o parágrafo guardado. 150 por pessoa e um teto geral
// (EMAIL_IA_MAX_DIA) seguram um cliente fora da curva ou um laço.
const MAX_POR_PESSOA_DIA = 150;
const MAX_GERAL_DIA = Number(process.env.EMAIL_IA_MAX_DIA) || 4000;

const textos = criarCacheLimitado(2 * 1024 * 1024);      // CvPath -> texto do currículo
const paragrafos = criarCacheLimitado(1024 * 1024);      // pessoa:vaga:cv -> parágrafo ('' = sem)
const contagem = { dia: '', geral: 0, porPessoa: new Map(), falhas: 0, tokens: 0 };

function hoje() { return new Date().toISOString().slice(0, 10); }
function podeChamar(userId) {
    if (contagem.dia !== hoje()) Object.assign(contagem, { dia: hoje(), geral: 0, porPessoa: new Map(), falhas: 0, tokens: 0 });
    return contagem.geral < MAX_GERAL_DIA && (contagem.porPessoa.get(userId) || 0) < MAX_POR_PESSOA_DIA;
}
function contar(userId) {
    contagem.geral += 1;
    contagem.porPessoa.set(userId, (contagem.porPessoa.get(userId) || 0) + 1);
}

/**
 * Quanto de email com IA o plano dá: `true` (todas), um número por dia, ou 0.
 * Plano vencido não tem.
 */
export function limiteEmailIa(user) {
    const ativo = !user?.PlanExpiresAt || new Date(user.PlanExpiresAt).getTime() > Date.now();
    if (!ativo || !config.ai?.providers?.openai?.configured) return 0;
    return planOf(user?.Plan).emailIa || 0;
}

/** Envios de hoje que saíram com o parágrafo da IA (o dia é o mesmo da cota). */
async function usadasHoje(userId) {
    const [r] = await sql`select count(*)::int as n from "Applications" where "UserId" = ${userId} and "EmailIa" and "SentAt"::date = current_date`;
    return r.n;
}

/** Esta vaga leva o parágrafo? Erro na contagem = não leva (vai o modelo). */
export async function vagaComIa(user, matchScore) {
    const limite = limiteEmailIa(user);
    if (!limite) return false;
    if (limite === true) return true;
    try { return iaNestaVaga({ limite, usadasHoje: await usadasHoje(user.Id), matchScore }); }
    catch { return false; }
}

/** Texto do PDF do currículo, guardado (o currículo sob medida usa o mesmo). */
export async function textoDoCv(cvPath) {
    const guardado = textos.ler(cvPath);
    if (guardado !== undefined) return guardado;
    const texto = await textoDoCurriculo(await getCvBuffer(cvPath), cvPath);
    if (texto) textos.guardar(cvPath, texto);
    return texto;
}

async function chamarIa(mensagem) {
    const { apiKey, baseUrl } = config.ai.providers.openai;
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), TEMPO_MAXIMO_MS);
    try {
        const r = await fetch(baseUrl, {
            method: 'POST', signal: controle.signal,
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: MODELO,
                messages: [{ role: 'system', content: SISTEMA_EMAIL_IA }, { role: 'user', content: mensagem }],
                response_format: { type: 'json_object' }, reasoning_effort: 'low', max_completion_tokens: 1500,
            }),
        });
        const data = await r.json().catch(() => null);
        if (!r.ok) throw new Error(`OpenAI ${r.status}: ${String(data?.error?.message || '').slice(0, 160)}`);
        contagem.tokens += Number(data?.usage?.total_tokens) || 0;
        return data?.choices?.[0]?.message?.content || '';
    } finally {
        clearTimeout(timer);
    }
}

/**
 * O parágrafo da IA para esta vaga, ou null. Guardado por pessoa, vaga e currículo:
 * a prévia e o envio (e o retry do worker) pagam uma chamada só.
 */
export async function paragrafoDaVaga({ user, profile, job, lang, matchScore = 0 }) {
    if (!profile?.CvPath || !job || !(await vagaComIa(user, matchScore))) return null;
    const chave = `${user.Id}:${job.Id}:${profile.CvPath}:${lang}`;
    const guardado = paragrafos.ler(chave);
    if (guardado !== undefined) return guardado || null;
    if (!podeChamar(user.Id)) return null;
    contar(user.Id);
    try {
        const curriculo = await textoDoCv(profile.CvPath);
        if (curriculo.length < 200) { paragrafos.guardar(chave, ''); return null; }
        const p = lerResposta(await chamarIa(mensagemParaIa({ curriculo, job, lang })), { curriculo });
        paragrafos.guardar(chave, p || '');
        if (!p) contagem.falhas += 1;
        return p;
    } catch (e) {
        contagem.falhas += 1;
        console.warn(`email-ia: segue o modelo (${e.message})`);
        return null;
    }
}

/** O modelo com o parágrafo da IA, ou o modelo como veio. Nunca lança. */
export async function modeloComIa(tpl, contexto) {
    try {
        const p = await paragrafoDaVaga(contexto);
        return p ? { ...tpl, body: inserirParagrafo(tpl.body, p), comIa: true } : tpl;
    } catch {
        return tpl;
    }
}

/** Números do dia, para o admin e o log. */
export function estatisticasEmailIa() {
    return { dia: contagem.dia, chamadas: contagem.geral, falhas: contagem.falhas, tokens: contagem.tokens, pessoas: contagem.porPessoa.size };
}
