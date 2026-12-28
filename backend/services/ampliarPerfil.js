import sql from '../lib/sql.js';
import { planOf } from '../config/plans.js';
import { vagasDoFeed } from './feedCache.js';
import { idsComDislike } from './jobFeedback.js';
import { candidatasDoPerfil, shapeJob, getMatches, invalidateMatches } from './jobsQuery.js';
import { umaPorRecrutador, contatadosRecentes } from './mesmoRecrutador.js';
import { variantesDoPerfil, melhoresSugestoes, temPoucaVaga, podeLimitarIdade } from './ampliarPerfilLogic.js';
import { vagasComEmailMorto } from './emailVoltou.js';
import { perfilDoUsuario } from './perfis.js';
import { DIAS_POST_ANTIGO } from '../config/idadeVaga.js';
import { esquecerVagasPorLink } from './vagasPorLink.js';
import { foraDoSalario, salarioDaVaga } from './salarioLogic.js';

// =========================
// "Seu perfil tem pouca vaga" (Vagas): quanto cada mudança no perfil traria
// =========================
// Mede no feed REAL da pessoa: as mesmas vagas em memória, as mesmas que ela já
// enviou ou recusou, um currículo por recrutador. Só calcula para quem tem pouca
// vaga, e guarda 10 minutos por pessoa: são alguns filtros sobre ~10 mil vagas.

const GUARDA_MS = 10 * 60 * 1000;
const memo = new Map();

async function contexto(userId, perfilId = null) {
    const perfil = await perfilDoUsuario(userId, perfilId);
    const vagas = await vagasDoFeed();
    const candidaturas = await sql`select "JobId" from "Applications" where "UserId" = ${userId}`;
    const resolvidas = new Set([...candidaturas.map((r) => String(r.JobId)), ...await idsComDislike(userId), ...await vagasComEmailMorto(vagas, userId)]);
    return { perfil, resolvidas, contatados: await contatadosRecentes(userId), vagas };
}

function contar(ctx, perfil) {
    const lista = candidatasDoPerfil(ctx.vagas, perfil, ctx.resolvidas)
        .map((j) => shapeJob(j, perfil, new Set()))
        .sort((a, b) => b.matchScore - a.matchScore);
    return umaPorRecrutador(lista, ctx.contatados).length;
}

/** Perfil salvo muda o feed: a sugestão guardada cai junto (senão a tela mostra a de antes). */
export function esquecerSugestoes(userId) {
    memo.delete(userId);
    for (const k of semSalario.keys()) if (k.startsWith(`${userId}:`)) semSalario.delete(k);
}

// =========================
// Quantas vagas sobram com o filtro de salário (28/12/2026)
// =========================
// A tela pergunta a cada mudança no campo. O feed da pessoa SEM o filtro de salário
// fica guardado 2 minutos, e cada pergunta só aplica o salário por cima.
const semSalario = new Map(); // "userId:perfilId" -> { em, promise }
const SALARIO_MS = 2 * 60 * 1000;

async function feedSemSalario(userId, perfilId) {
    const ctx = await contexto(userId, perfilId);
    const livre = { ...ctx.perfil, SalaryMin: null, StrictSalary: false };
    const vagas = candidatasDoPerfil(ctx.vagas, livre, ctx.resolvidas)
        .map((j) => ({ job: j, ...shapeJob(j, livre, new Set()) }))
        .sort((a, b) => b.matchScore - a.matchScore);
    return { vagas, contatados: ctx.contatados, perfil: ctx.perfil };
}

/** { total, ficam, comSalario }: o feed sem o filtro, com ele, e quantas dizem o salário. */
export async function contarPeloSalario(userId, perfilId = null, filtro = null) {
    const chave = `${userId}:${perfilId || ''}`;
    let g = semSalario.get(chave);
    if (!g || Date.now() - g.em > SALARIO_MS) {
        const promise = feedSemSalario(userId, perfilId).catch((e) => { semSalario.delete(chave); throw e; });
        g = { em: Date.now(), promise };
        semSalario.set(chave, g);
        if (semSalario.size > 30) semSalario.delete(semSalario.keys().next().value);
    }
    const { vagas, contatados, perfil } = await g.promise;
    const f = filtro || perfil;
    const conta = (lista) => umaPorRecrutador(lista, contatados).length;
    return {
        total: conta(vagas),
        ficam: conta(vagas.filter((v) => !foraDoSalario(v.job, f))),
        comSalario: conta(vagas.filter((v) => salarioDaVaga(v.job))),
    };
}

/** { total, pouca, sugestoes: [{ id, texto, ganho }] } */
export async function sugestoesDePerfil(user) {
    const guardado = memo.get(user.Id);
    if (guardado && Date.now() - guardado.em < GUARDA_MS) return guardado.valor;
    const total = (await getMatches(user.Id)).length;
    const limite = planOf(user.Plan).dailyLimit;
    let valor = { total, pouca: false, sugestoes: [] };
    if (temPoucaVaga(total, limite)) {
        const ctx = await contexto(user.Id);
        if (ctx.perfil) {
            const medidas = variantesDoPerfil(ctx.perfil).map((v) => ({
                id: v.id, texto: v.texto, ganho: contar(ctx, { ...ctx.perfil, ...v.patch }) - total,
            }));
            valor = { total, pouca: true, sugestoes: melhoresSugestoes(medidas) };
        }
    }
    memo.set(user.Id, { em: Date.now(), valor });
    if (memo.size > 1000) memo.delete(memo.keys().next().value);
    return valor;
}

/** Aplica a sugestão `id` no perfil. O servidor recalcula o patch: o cliente só escolhe. */
export async function aplicarSugestao(user, id) {
    const [perfil] = await sql`select * from "Profiles" where "UserId" = ${user.Id}`;
    const v = perfil && variantesDoPerfil(perfil).find((x) => x.id === id);
    if (!v) return { aplicada: false };
    const p = v.patch;
    if (p.Levels) await sql`update "Profiles" set "Levels" = ${sql.json(p.Levels)}, "UpdatedAt" = now() where "UserId" = ${user.Id}`;
    if (p.Areas) await sql`update "Profiles" set "Areas" = ${sql.json(p.Areas)}, "UpdatedAt" = now() where "UserId" = ${user.Id}`;
    if (p.Modalities) await sql`update "Profiles" set "Modalities" = ${sql.json(p.Modalities)}, "UpdatedAt" = now() where "UserId" = ${user.Id}`;
    if (p.PostingDays != null) await sql`update "Profiles" set "PostingDays" = ${p.PostingDays}, "UpdatedAt" = now() where "UserId" = ${user.Id}`;
    if (p.Region) await sql`update "Profiles" set "Region" = ${p.Region}, "UpdatedAt" = now() where "UserId" = ${user.Id}`;
    if (p.StrictModality === false) await sql`update "Profiles" set "StrictModality" = false, "UpdatedAt" = now() where "UserId" = ${user.Id}`;
    if (p.StrictSalary === false) await sql`update "Profiles" set "StrictSalary" = false, "UpdatedAt" = now() where "UserId" = ${user.Id}`;
    if ('SalaryMin' in p) await sql`update "Profiles" set "SalaryMin" = null, "UpdatedAt" = now() where "UserId" = ${user.Id}`;
    if (p.RequiredKeywords) await sql`update "Profiles" set "RequiredKeywords" = ${sql.json(p.RequiredKeywords)}, "UpdatedAt" = now() where "UserId" = ${user.Id}`;
    invalidateMatches(user.Id);
    esquecerVagasPorLink(user.Id);
    memo.delete(user.Id);
    const total = (await getMatches(user.Id)).length;
    console.log(`📈 perfil ampliado: user ${user.Id}, "${v.texto}" → ${total} vagas`);
    return { aplicada: true, texto: v.texto, total };
}

// =========================
// O contrário: "só vagas de até 90 dias" (28/12/2026)
// =========================
// Oferecido em Enviadas quando a pessoa avisa que voltou o email de um post antigo.
// Ninguém perde vaga sem pedir (o corte geral segue em 6 meses, decisão do dono), e
// a tela mostra antes quantas vagas sobram: num pagante, foi de ~1.885 para ~610.
// Vale para o perfil que mandou aquele currículo (principal ou o segundo).

/** { oferecer, hoje, ficam } */
export async function ofertaSoRecentes(userId, perfilId = null) {
    const ctx = await contexto(userId, perfilId);
    if (!podeLimitarIdade(ctx.perfil)) return { oferecer: false };
    const ficam = contar(ctx, { ...ctx.perfil, PostingDays: DIAS_POST_ANTIGO });
    return { oferecer: ficam > 0, hoje: contar(ctx, ctx.perfil), ficam };
}

/** Liga o filtro de 90 dias. Nunca afrouxa quem já usa 30 ou 60. */
export async function ligarSoRecentes(userId, perfilId = null) {
    const perfil = await perfilDoUsuario(userId, perfilId);
    if (!podeLimitarIdade(perfil)) return { ligado: false };
    if (perfilId) {
        await sql`update "PerfisExtras" set "Dados" = "Dados" || ${sql.json({ PostingDays: DIAS_POST_ANTIGO })}, "UpdatedAt" = now()
            where "Id" = ${Number(perfilId)} and "UserId" = ${userId}`;
    } else {
        await sql`update "Profiles" set "PostingDays" = ${DIAS_POST_ANTIGO}, "UpdatedAt" = now() where "UserId" = ${userId}`;
    }
    invalidateMatches(userId);
    esquecerVagasPorLink(userId);
    memo.delete(userId);
    return { ligado: true };
}
