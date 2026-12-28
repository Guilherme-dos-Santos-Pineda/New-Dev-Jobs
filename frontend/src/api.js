// Cliente HTTP central. O token vem da sessão do Supabase.
import { supabase } from './lib/supabase.js';

// Em dev o Vite faz proxy de /api → :3001 (VITE_API_URL vazio).
// Em produção, defina VITE_API_URL com a URL do serviço da API (ex.: https://newdevjobs-api.onrender.com).
const API_BASE = import.meta.env.VITE_API_URL || '';

// Memoiza o token da sessão para não chamar getSession() a cada request (num
// Promise.all de N chamadas seriam N leituras de storage). O onAuthStateChange
// abaixo invalida o cache em login/logout/refresh de token.
let cachedToken;

if (supabase) {
    supabase.auth.onAuthStateChange((_event, session) => {
        cachedToken = session?.access_token || null;
    });
}

/**
 * Header de autenticação, ou {} quando não há sessão.
 *
 * O memo NÃO pode transformar "ainda não carregou" em "não tem token". Antes,
 * uma flag `tokenResolved` era ligada na primeira leitura: se naquele instante a
 * sessão ainda estava sendo restaurada do storage, o token ficava gravado como
 * null e TODA requisição seguinte saía sem Authorization — o backend devolvia
 * 401 sem sequer registrar log (ele só loga quando o Supabase REJEITA um token,
 * não quando nenhum chega). Enquanto houver token nulo, relemos a sessão.
 */
async function authHeader() {
    if (!supabase) return {};
    if (!cachedToken) {
        const { data } = await supabase.auth.getSession();
        cachedToken = data.session?.access_token || null;
    }
    return cachedToken ? { Authorization: `Bearer ${cachedToken}` } : {};
}

// Durante um deploy o nginx devolve uma página HTML, e sem internet o fetch falha.
// Nos dois casos a pessoa via o erro técnico cru ("Unexpected token <").
const SERVIDOR_FORA = 'Não conseguimos falar com o servidor agora. Tente de novo em instantes.';

async function request(method, path, body, opts = {}) {
    const { isForm, _retry } = opts;
    const headers = { ...(await authHeader()) };
    const mandouToken = Boolean(headers.Authorization);

    let payload;
    if (isForm) {
        payload = body; // FormData — browser define o Content-Type
    } else if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
    }

    let res;
    try {
        res = await fetch(`${API_BASE}/api${path}`, { method, headers, body: payload });
    } catch {
        throw new Error(SERVIDOR_FORA);
    }

    // Token pode ter expirado: força refresh da sessão e tenta de novo UMA vez.
    // Evita o "sessão caiu" quando o access_token expira mas o refresh ainda é válido.
    if (res.status === 401 && supabase && !_retry) {
        try {
            const { data } = await supabase.auth.refreshSession();
            cachedToken = data.session?.access_token || null;
        } catch { cachedToken = null; }
        if (cachedToken) return request(method, path, body, { ...opts, _retry: true });
    }

    const text = await res.text();
    let data = null;
    let legivel = true;
    try { data = text ? JSON.parse(text) : null; } catch { legivel = false; }

    if (!res.ok || !legivel) {
        const err = new Error(data?.error || SERVIDOR_FORA);
        err.status = res.status;
        // Distingue "o servidor recusou o MEU token" de "eu nem tinha token para
        // mandar". Sem isso, uma falta transitória de token (sessão ainda sendo
        // restaurada) era lida como sessão inválida e derrubava o usuário.
        err.tokenEnviado = mandouToken;
        throw err;
    }
    return data;
}

// Classifica um erro do request(): distingue "não autenticado" de "backend indisponível".
// - 401/403            → sessão recusada pelo backend → 'unauthorized'
// - sem status (TypeError de rede) ou 5xx → servidor fora/inacessível → 'unreachable'
export function classifyApiError(err) {
    const status = err?.status;
    if (status === 401 || status === 403) return 'unauthorized';
    return 'unreachable';
}

export const api = {
    // auth (identidade vem do Supabase; aqui só dados do app)
    me: () => request('GET', '/auth/me'),
    logout: () => request('POST', '/auth/logout'),
    googleAuthUrl: () => request('GET', '/auth/google/url'),
    disconnectGoogle: () => request('POST', '/auth/disconnect-google'),
    updateSettings: (data) => request('PUT', '/auth/settings', data),
    atualizarNome: (nome) => request('PUT', '/auth/nome', { nome }),

    // email de teste
    sendTestEmail: (to) => request('POST', '/email/test', { to }),

    // templates
    getTemplate: (lang = 'pt') => request('GET', `/templates?lang=${lang}`),
    saveTemplate: (data) => request('PUT', '/templates', data),
    resetTemplate: (lang = 'pt') => request('POST', '/templates/reset', { lang }),
    previewApplication: (data) => request('POST', '/applications/preview', data),

    // profile
    getProfile: () => request('GET', '/profile'),
    updateProfile: (data) => request('PUT', '/profile', data),
    getCatalogo: () => request('GET', '/billing/catalogo'),
    conviteAutomatico: () => request('GET', '/billing/convite'),
    indicacao: () => request('GET', '/indicacao'),
    pushEstado: () => request('GET', '/push'),
    pushInscrever: (subscription) => request('POST', '/push/inscrever', { subscription }),
    pushCancelar: (endpoint) => request('POST', '/push/cancelar', { endpoint }),
    pushPrefs: (prefs) => request('PUT', '/push/prefs', prefs),
    pushTeste: () => request('POST', '/push/teste'),
    emailVoltou: (applicationId) => request('POST', `/applications/${applicationId}/email-voltou`),
    bloquearRecrutador: (applicationId, alvo) => request('POST', `/applications/${applicationId}/bloquear`, { alvo }),
    enviarOrigem: (data) => request('POST', '/indicacao/origem', data),
    confirmarPagamento: (sessionId) => request('POST', '/billing/confirmar', { sessionId }),
    autoEnvio: (ativo) => request('PUT', '/auth/auto-envio', { ativo }),
    resetProfile: () => request('POST', '/profile/reset'),
    // A confirmacao digitada vai no corpo: o servidor recusa sem ela, entao um
    // DELETE disparado por engano (ou por CSRF) nao apaga nada.
    deleteProfile: (confirmacao) => request('DELETE', '/profile', { confirmacao }),
    uploadCv: (file) => {
        const fd = new FormData();
        fd.append('cv', file);
        return request('POST', '/profile/cv', fd, { isForm: true });
    },
    importLinkedin: (file) => {
        const fd = new FormData();
        fd.append('pdf', file);
        return request('POST', '/profile/import-linkedin', fd, { isForm: true });
    },

    // applications
    getApplications: (params = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
        return request('GET', `/applications${qs ? `?${qs}` : ''}`);
    },
    // editado ({ subject, body }): só para este envio, o modelo do perfil não muda.
    // perfilId: de qual perfil sai o envio (segundo perfil, plano pago); null = o principal.
    apply: (jobId, editado, perfilId = null) => request('POST', '/applications', { jobId, ...(editado || {}), ...(perfilId ? { perfilId } : {}) }),

    // jobs matches + fila de envio
    getMatches: (perfilId = null) => request('GET', `/jobs/matches${perfilId ? `?perfil=${encodeURIComponent(perfilId)}` : ''}`),
    // Segundo perfil (plano pago): mesmo formato de /profile ({ profile }).
    perfis: () => request('GET', '/perfis'),
    criarPerfil: (nome) => request('POST', '/perfis', { nome }),
    getPerfil: (id) => request('GET', `/perfis/${encodeURIComponent(id)}`),
    updatePerfil: (id, data) => request('PUT', `/perfis/${encodeURIComponent(id)}`, data),
    renomearPrincipal: (nome) => request('PUT', '/perfis/principal', { nome }),
    apagarPerfilExtra: (id) => request('DELETE', `/perfis/${encodeURIComponent(id)}`),
    uploadCvPerfil: (id, file) => {
        const fd = new FormData();
        fd.append('cv', file);
        return request('POST', `/perfis/${encodeURIComponent(id)}/cv`, fd, { isForm: true });
    },
    vagasPorLink: (filtros = {}) => {
        const qs = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v)).toString();
        return request('GET', `/jobs/links${qs ? `?${qs}` : ''}`);
    },
    analiseCv: () => request('GET', '/curriculo/analise'),
    analisarCv: () => request('POST', '/curriculo/analise'),
    analiseCvAntiga: (id) => request('GET', `/curriculo/analise/${encodeURIComponent(id)}`),
    salvarCurriculoAnalise: (id, curriculo) => request('PUT', `/curriculo/analise/${encodeURIComponent(id)}/curriculo`, { curriculo }),
    adminRoboPlano: () => request('GET', '/admin/robo-plano'),
    adminGithub: () => request('GET', '/admin/github'),
    adminIndicacoes: () => request('GET', '/admin/indicacoes'),
    adminPagantes: () => request('GET', '/admin/pagantes'),
    adminParceiros: () => request('GET', '/admin/parceiros'),
    minhaChaveMcp: () => request('GET', '/mcp/chave'),
    criarChaveMcp: () => request('POST', '/mcp/chave'),
    cancelarChaveMcp: () => request('DELETE', '/mcp/chave'),
    adminMcp: () => request('GET', '/admin/mcp'),
    adminMcpConvidar: (email) => request('POST', '/admin/mcp', { email }),
    adminMcpTirar: (id) => request('DELETE', '/admin/mcp/' + encodeURIComponent(id)),
    adminSeguranca: () => request('GET', '/admin/seguranca'),
    adminParceiroCriar: (vaga) => request('POST', '/admin/parceiros', vaga),
    adminParceiroEncerrar: (id) => request('POST', '/admin/parceiros/' + encodeURIComponent(id) + '/encerrar'),
    vagaLinkAbriu: (id) => request('POST', '/jobs/links/' + encodeURIComponent(id) + '/abriu'),
    adminPaganteDica: (id) => request('GET', '/admin/pagantes/' + encodeURIComponent(id) + '/dica'),
    adminPaganteFalei: (id, falei) => request('POST', '/admin/pagantes/' + encodeURIComponent(id) + '/falei', { falei }),
    adminRodarGithub: () => request('POST', '/admin/github/rodar'),
    adminRodarRobo: (userId) => request('POST', `/admin/robo-plano/${encodeURIComponent(userId)}/rodar`),
    versoesCv: () => request('GET', '/curriculo/versoes'),
    contarPeloSalario: ({ min, so, perfil }) => request('GET', `/profile/salario?min=${Number(min) || 0}&so=${so ? 1 : 0}${perfil ? `&perfil=${perfil}` : ''}`),
    ofertaSoRecentes: (perfil) => request('GET', `/profile/recentes${perfil ? `?perfil=${perfil}` : ''}`),
    ligarSoRecentes: (perfil) => request('POST', '/profile/recentes', { perfil }),
    ampliarPerfil: () => request('GET', '/profile/ampliar'),
    aplicarAmpliacao: (id) => request('POST', '/profile/ampliar', { id }),
    iaNosEnvios: (ligado) => request('PUT', '/curriculo/versoes/nos-envios', { ligado }),
    gerarVersaoCv: (area, lang) => request('POST', '/curriculo/versoes', { area, lang }),
    aprovarVersaoCv: (id) => request('POST', `/curriculo/versoes/${encodeURIComponent(id)}/aprovar`),
    apagarVersaoCv: (id) => request('DELETE', `/curriculo/versoes/${encodeURIComponent(id)}`),
    editarVersaoCv: (id, curriculo) => request('PUT', `/curriculo/versoes/${encodeURIComponent(id)}`, { curriculo }),
    // Aparência do currículo da IA (só no Automático + IA): fonte, layout, cor, pedido à IA.
    estiloCv: () => request('GET', '/curriculo/estilo'),
    salvarEstiloCv: (estilo) => request('PUT', '/curriculo/estilo', { estilo }),
    pedirEstiloCv: (pedido, estilo) => request('POST', '/curriculo/estilo/ia', { pedido, estilo }),
    previaEstiloCv: async (estilo) => {
        const r = await fetch(`${API_BASE}/api/curriculo/estilo/previa`, {
            method: 'POST', headers: { ...(await authHeader()), 'Content-Type': 'application/json' }, body: JSON.stringify({ estilo }),
        });
        if (!r.ok) throw new Error('Não deu para montar a prévia.');
        return { blob: await r.blob(), exemplo: r.headers.get('X-Cv-Exemplo') === '1' };
    },
    // Vagas remotas do dia + post pronto para divulgar (igual para todos).
    // O post pronto so vem com ?post=1 E se o usuario for admin (checado no servidor).
    getHighlights: ({ post } = {}) => request('GET', `/highlights${post ? '?post=1' : ''}`),
    applyHighlights: (jobIds) => request('POST', '/highlights/apply', { jobIds }),
    // A listagem manda a descrição truncada; esta busca o texto completo de UMA vaga.
    getJob: (id) => request('GET', `/jobs/${id}`),
    // Email pronto (destinatario, assunto, corpo) para a pessoa mandar do Gmail
    // DELA, sem conectar conta nenhuma. Gasta uma unidade da cota do dia e tira
    // a vaga do feed, igual a um envio de verdade.
    composeJob: (id) => request('POST', `/jobs/${id}/compose`),
    colarLink: (url) => request('POST', '/jobs/colar', { url }),
    // 👍/👎 numa vaga (voto 1, -1 ou 0 para desfazer). O 👎 tira a vaga do feed.
    jobFeedback: (id, voto, motivo) => request('POST', `/jobs/${id}/feedback`, { voto, motivo }),
    jobFeedbackMine: () => request('GET', '/jobs/feedback/mine'),
    // "Algum recrutador te respondeu?": resposta é nada, sim ou emprego.
    retorno: () => request('GET', '/retorno'),
    responderRetorno: (resposta) => request('POST', '/retorno', { resposta }),
    queueStart: (mode, jobIds, perfilId = null) => request('POST', '/queue', { mode, jobIds, ...(perfilId ? { perfilId } : {}) }),
    queueStatus: () => request('GET', '/queue'),
    queueStop: () => request('POST', '/queue/stop'),

    // Relato de bug (canal privado; o mural publico e /feedback)
    reportBug: (payload) => request('POST', '/bugs', payload),
    myBugs: () => request('GET', '/bugs/mine'),
    adminBugs: (status) => request('GET', '/bugs' + (status ? `?status=${status}` : '')),
    adminBugUpdate: (id, patch) => request('PUT', `/bugs/${id}`, patch),

    // admin
    adminOverview: () => request('GET', '/admin/overview'),
    adminUsers: (params = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
        return request('GET', `/admin/users${qs ? `?${qs}` : ''}`);
    },
    adminUser: (id) => request('GET', `/admin/users/${id}`),
    adminConcederPlano: (id, plan, dias) => request('PATCH', `/admin/users/${id}/plan`, { plan, dias }),
    adminDeleteUser: (id) => request('DELETE', `/admin/users/${id}`),
    adminGetSources: () => request('GET', '/admin/sources'),
    adminAddSource: (url, label) => request('POST', '/admin/sources', { url, label }),
    adminToggleSource: (id, active) => request('PATCH', `/admin/sources/${id}`, { active }),
    adminDeleteSource: (id) => request('DELETE', `/admin/sources/${id}`),
    // bots / scraper
    adminRecruiters: (params = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
        return request('GET', `/admin/recruiters${qs ? `?${qs}` : ''}`);
    },
    adminRecruiterStats: () => request('GET', '/admin/recruiters/stats'),
    adminUpdateRecruiter: (id, status) => request('PATCH', `/admin/recruiters/${id}`, { status }),
    adminRunScraper: (type, params) => request('POST', '/admin/scraper/run', { type, params }),
    adminScraperRuns: () => request('GET', '/admin/scraper/runs'),
    // robôs agendados (automação)
    adminSchedules: () => request('GET', '/admin/schedules'),
    adminCreateSchedule: (data) => request('POST', '/admin/schedules', data),
    adminUpdateSchedule: (id, data) => request('PATCH', `/admin/schedules/${id}`, data),
    adminDeleteSchedule: (id) => request('DELETE', `/admin/schedules/${id}`),
    adminBulkSchedules: (action, ids) => request('POST', '/admin/schedules/bulk', { action, ids }),
    adminJobs: (params = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
        return request('GET', `/admin/jobs${qs ? `?${qs}` : ''}`);
    },
    adminRaw: (params = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
        return request('GET', `/admin/raw${qs ? `?${qs}` : ''}`);
    },
    // Tela de robôs: robôs + última execução + números da semana + crédito, numa chamada.
    adminRobots: () => request('GET', '/admin/robots'),
    // "Não é vaga de TI": sai do feed de todos e não volta numa reclassificação.
    adminRemoverVaga: (id) => request('POST', `/admin/jobs/${id}/remover`),
    adminRestaurarVaga: (id) => request('POST', `/admin/jobs/${id}/restaurar`),
    adminRawStatus: (id, status) => request('PATCH', `/admin/raw/${id}`, { status }),
    adminReprocess: (id) => request('POST', `/admin/raw/${id}/reprocess`),
    adminRawBulk: (action, status) => request('POST', '/admin/raw/bulk', { action, status }),
    adminCv: async (id) => {
        const r = await fetch(`${API_BASE}/api/admin/users/${id}/cv`, { headers: await authHeader() });
        if (!r.ok) throw new Error('Não deu para abrir o currículo.');
        return r.blob();
    },
    adminAiStats: () => request('GET', '/admin/ai-stats'),
    adminApifyReset: () => request('POST', '/admin/apify/reset'),
    // Perfis apagados: so admin ve. Se a conta foi tomada, quem esta com ela nao
    // pode apagar o backup tambem.
    // Cascata de filtros de UM usuario: mostra em qual etapa as vagas somem.
    adminUserFeed: (id) => request('GET', `/admin/users/${id}/feed`),
    adminProfileBackups: () => request('GET', '/admin/profile-backups'),
    adminProfileBackup: (id) => request('GET', `/admin/profile-backups/${id}`),
    adminRestoreProfile: (id) => request('POST', `/admin/profile-backups/${id}/restore`),
    adminReport: () => request('GET', '/admin/report'),
    adminAnaliseCv: () => request('GET', '/admin/analise-cv'),
    adminAnaliseCvDetalhe: (id) => request('GET', `/admin/analise-cv/${id}`),
    adminAnaliseCvControle: (patch) => request('PUT', '/admin/analise-cv/controle', patch),
    adminAnaliseCvPessoa: (ajuste) => request('PUT', '/admin/analise-cv/pessoa', ajuste),
    adminLiberarIa: (email, dias) => request('PUT', '/admin/analise-cv/ia', { email, dias }),
    adminCampaigns: () => request('GET', '/admin/campaigns'),
    adminCreateCampaign: (payload) => request('POST', '/admin/campaigns', payload),
    adminCampaignStatus: (id, status) => request('POST', `/admin/campaigns/${id}/status`, { status }),
    adminDeleteCampaign: (id) => request('DELETE', `/admin/campaigns/${id}`),

    // billing / planos
    getPlans: () => request('GET', '/billing/plans'),
    getUsage: () => request('GET', '/billing/me'),
    getSubscription: () => request('GET', '/billing/subscription'),
    setPlan: (plan, userId) => request('POST', '/billing/set-plan', { plan, userId }),
    checkout: (plan) => request('POST', '/billing/checkout', { plan }),
    checkoutIa: () => request('POST', '/billing/checkout-ia'),
    billingHistory: () => request('GET', '/billing/history'),
    billingPortal: () => request('POST', '/billing/portal'),

    // stats / dashboard
    getStats: () => request('GET', '/stats'),
    getDashboard: () => request('GET', '/dashboard'),

    // ranking
    getRanking: () => request('GET', '/ranking'),

    // feedback
    getFeedback: (limit) => request('GET', `/feedback${limit ? `?limit=${limit}` : ''}`),
    postFeedback: (data) => request('POST', '/feedback', data),
    updateFeedback: (id, data) => request('PUT', `/feedback/${id}`, data),
    deleteFeedback: (id) => request('DELETE', `/feedback/${id}`),
    feedbackPedir: () => request('GET', '/feedback/pedir'),
    votarFeedback: (id, voto) => request('POST', `/feedback/${id}/voto`, { voto }),
    comentarFeedback: (id, message) => request('POST', `/feedback/${id}/comentarios`, { message }),
    apagarComentario: (id) => request('DELETE', `/feedback/comentarios/${id}`),
};
