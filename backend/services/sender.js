import sql from '../lib/sql.js';
import { computeMatch } from './matching.js';
import { renderEmail } from './templates.js';
import { idiomaDaVaga, naoEVaga } from './classify.js';
import { sendApplicationEmail } from './mailer.js';
import { remetente } from './nomeUsuario.js';
import { getCvBuffer } from '../lib/cvStorage.js';
import { versaoParaEnvio } from './cvVersoes.js';
import { curriculoEmPdf, nomeDoAnexo } from './cvPdf.js';
import { estiloDoUsuario } from './cvEstilo.js';
import { resolveTemplate } from '../routes/templates.js';
import { invalidateMatches, bloqueadaPeloUsuario } from './jobsQuery.js';
import { jaContatado, enderecos } from './mesmoRecrutador.js';
import { enderecosSemDominio } from './emailDominio.js';
import { emailDeContatoValido, ehErroDeDestinatario } from './emailContato.js';
import { premiarIndicacao } from './indicacao.js';
import { emailsBloqueados, emailsQueVoltaramPara } from './emailVoltou.js';
import { perfilDoUsuario } from './perfis.js';
import { modeloComIa } from './emailIa.js';
import { curriculoParaVaga } from './cvSobMedida.js';

class ApplyError extends Error {
    constructor(message, status = 400) { super(message); this.status = status; }
}

/**
 * Verifica os pré-requisitos do usuário para enviar candidaturas.
 * Lança ApplyError se algo faltar. @returns { user, profile }
 */
// `perfilId` vazio = perfil principal; senão o segundo perfil (perfis.js), com o currículo dele.
export async function assertCanSend(userId, perfilId = null) {
    const [user] = await sql`select * from "Users" where "Id" = ${userId}`;
    if (!user) throw new ApplyError('Usuário não encontrado', 404);
    if (!user.GoogleConnected) throw new ApplyError('Conecte sua conta Google antes de enviar', 403);
    const profile = await perfilDoUsuario(userId, perfilId);
    // 422, não 403: no worker, 403 derruba o lote inteiro (é erro da CONTA), e
    // o segundo perfil sem currículo não pode parar os envios do principal.
    if (perfilId && !profile) throw new ApplyError('Este perfil não está mais ativo (o plano venceu ou ele foi apagado).', 422);
    if (!profile) throw new ApplyError('Complete seu perfil antes de enviar', 403);
    if (!profile.CvPath) throw new ApplyError(perfilId ? `Anexe o currículo do perfil "${profile.PerfilNome}" antes de enviar por ele.` : 'Faça upload do seu currículo antes de enviar', perfilId ? 422 : 403);
    return { user, profile };
}

/**
 * Candidata-se a uma vaga (renderiza template + envia email + registra).
 * @returns { applicationId, skipped }
 */
// `editado` ({ subject, body }) vale só para este envio: ver services/emailEditado.js.
// `sobMedida` (só pela API / MCP, teste de 06/12/2026): um currículo feito para ESTA
// vaga, no formato das versões da IA, vira o PDF anexado no lugar do perfil.
export async function applyToJob(userId, jobId, editado = null, { sobMedida = null, perfilId = null } = {}) {
    const { user, profile } = await assertCanSend(userId, perfilId);
    const [job] = await sql`select j.*, r."Name" as "AutorNome" from "Jobs" j left join "Recruiters" r on r."Id" = j."RecruiterId" where j."Id" = ${jobId}`;
    if (!job) throw new ApplyError('Vaga não encontrada', 404);
    // ApplyError = falha DEFINITIVA: o worker marca a linha como `failed` e não
    // retenta. É o ponto crítico. "(11) 99153-5908" é truthy, então o `!job.Email`
    // sozinho deixava passar telefone e link; o Gmail recusava, o erro subia como
    // genérico, o worker chamava de transitório e retentava por 7 horas com a
    // linha presa em `queued` — e o painel do usuário ficava "enviando" sem fim.
    if (!emailDeContatoValido(job.Email)) throw new ApplyError('Vaga sem email de contato válido', 422);
    const [existing] = await sql`select "Id" from "Applications" where "UserId" = ${userId} and "JobId" = ${jobId}`;
    if (existing) return { skipped: true };
    // Post de quem procura emprego, ou vaga que o admin tirou, que já estava na fila.
    if (naoEVaga(job)) return { skipped: true, motivo: 'nao_e_vaga' };
    // Última trava da empresa bloqueada: o que entrou na fila antes do bloqueio,
    // ou por fora do feed, não pode sair para o chefe da pessoa.
    if (bloqueadaPeloUsuario(job, profile)) return { skipped: true, motivo: 'bloqueada' };
    // Um currículo por recrutador a cada 30 dias (services/mesmoRecrutador.js).
    // `skipped`, não erro: no worker a linha vira "pulada", não "falhou".
    if (await jaContatado(userId, job.Email, job.JobTitle)) return { skipped: true, motivo: 'recrutador' };
    // Domínio que não existe vira bounce na caixa da pessoa (services/emailDominio.js).
    const destinos = enderecos(job.Email);
    const semDominio = await enderecosSemDominio(destinos);
    if (semDominio.length === destinos.length) {
        throw new ApplyError('O email desta vaga não existe (o domínio não recebe email).', 422);
    }
    // Endereço que voltou (emailVoltou.js), para todos ou só para esta pessoa, e endereço
    // de domínio morto ao lado de um bom: saem da lista; sem nenhum, não envia.
    const fora = new Set([...await emailsBloqueados(), ...await emailsQueVoltaramPara(userId), ...semDominio]);
    const para = destinos.filter((e) => !fora.has(e));
    if (!para.length) throw new ApplyError('O email desta vaga não existe mais: voltou para quem já enviou.', 422);

    const match = computeMatch(profile, job);
    const lang = idiomaDaVaga(job);
    // Plano "Automático + IA": um parágrafo sobre ESTA vaga entra no modelo (emailIa.js).
    // Email editado pela pessoa vai como ela escreveu.
    const tpl = editado ? { subject: editado.subject, body: editado.body }
        : await modeloComIa(await resolveTemplate(userId, lang), { user, profile, job, lang, matchScore: match.score });
    const rendered = renderEmail({ subjectTemplate: tpl.subject, bodyTemplate: tpl.body, user, profile, job, lang });

    // Plano com IA e versão aprovada para este tipo de vaga: vai a versão (cvVersoes.js).
    // No segundo perfil vai sempre o currículo DELE: as versões da IA nasceram do
    // currículo do principal, e trocariam o currículo em inglês por um em português.
    // Plano "Automático + IA": nas 10 vagas compatíveis do dia, a IA adapta o
    // currículo a ESTA vaga (cvSobMedida.js); sem isso, a versão por tipo ou o PDF.
    const versao = sobMedida
        ? { buffer: await curriculoEmPdf(sobMedida, { lang, estilo: estiloDoUsuario(user) }), filename: nomeDoAnexo(sobMedida.nome || user.Name), versaoId: null, area: 'vaga', nome: 'Sob medida (MCP)' }
        : (await curriculoParaVaga({ user, profile, job, lang, matchScore: match.score }))
            || (perfilId ? null : await versaoParaEnvio(user, job));
    const cvBuffer = versao ? versao.buffer : await getCvBuffer(profile.CvPath);
    const nomeDoArquivo = versao ? versao.filename : profile.CvName;
    if (versao) console.log(`📎 envio com a versão ${versao.versaoId} (${versao.area}) do currículo, user ${userId}`);

    try {
        await sendApplicationEmail({
            userId, from: remetente(user), to: para.length === destinos.length ? job.Email : para.join(', '),
            subject: rendered.subject, html: rendered.html, text: rendered.text,
            attachmentContent: cvBuffer, filename: nomeDoArquivo,
        });
    } catch (e) {
        // Reconexão necessária = erro definitivo (retry não resolve); o worker marca falha.
        if (e.code === 'GOOGLE_REAUTH') throw new ApplyError(e.message, 403);
        // Cinto e suspensório: mesmo com a validação acima, se o Gmail recusar
        // por causa do DESTINATÁRIO, retentar não resolve nunca. Vira definitivo
        // aqui para o worker marcar `failed` na hora em vez de segurar a linha
        // em `queued` por horas.
        if (ehErroDeDestinatario(e)) throw new ApplyError(`Gmail recusou o destinatário: ${e.message}`, 422);
        throw e; // erros transitórios (rede/Gmail 5xx) sobem para o retry do pg-boss
    }

    const [created] = await sql`
        insert into "Applications" ("UserId", "JobId", "Status", "MatchScore", "Subject", "Body", "SentAt", "CvVersaoId", "CvVersaoNome", "PerfilId", "EmailIa")
        values (${userId}, ${jobId}, 'sent', ${match.score}, ${rendered.subject}, ${rendered.text}, now(),
                ${versao?.versaoId ?? null}, ${versao?.nome ?? null}, ${perfilId ? Number(perfilId) : null}, ${!!tpl.comIa})
        returning "Id"`;

    // A vaga saiu do conjunto "ainda não candidatadas": derruba o memo do
    // getMatches, senão ela reapareceria como disponível por até o TTL.
    invalidateMatches(userId);

    // Primeiro envio de quem veio por indicação: os dois ganham o bônus. Só consulta
    // o banco nessa situação; erro aqui nunca derruba o envio que já saiu.
    if (user.IndicadoPor && !user.IndicacaoPremiadaEm) premiarIndicacao(userId).catch((e) => console.warn('indicação:', e.message));

    return { applicationId: created.Id, matchScore: match.score };
}

export { ApplyError };
