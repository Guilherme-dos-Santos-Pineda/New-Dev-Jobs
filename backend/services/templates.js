import { pareceNomeDePessoa } from './highlights.js';
// =========================
// Engine de templates de email
// =========================

export const DEFAULT_LANG = 'pt';

// Metadados das variáveis (usados pela UI e documentação)
export const VARIABLES = [
    { key: 'job_title', label: '{job_title}', desc: 'Título/cargo da vaga' },
    { key: 'company', label: '{company}', desc: 'Nome da empresa' },
    { key: 'sender_name', label: '{sender_name}', desc: 'Seu nome como remetente' },
    { key: 'contact_info', label: '{contact_info}', desc: 'Suas informações de contato' },
    { key: 'whatsapp_link', label: '{whatsapp_link}', desc: "Palavra 'WhatsApp' clicável que abre conversa" },
    { key: 'linkedin_link', label: '{linkedin_link}', desc: "Palavra 'LinkedIn' clicável que abre seu perfil" },
    { key: 'github_link', label: '{github_link}', desc: "Palavra 'GitHub' clicável que abre seu perfil" },
    { key: 'portfolio', label: '{portfolio}', desc: "Palavra 'Portfólio' clicável que abre seu site" },
    { key: 'direct_contact', label: '{direct_contact}', desc: 'Frase convidando a falar no WhatsApp/LinkedIn (some se você não preencheu nenhum dos dois)' },
];

export const DEFAULTS = {
    en: {
        subject: 'Application for {job_title} at {company}',
        body:
`Hello {company},

My name is {sender_name} and I would like to apply for the {job_title} position. I believe my skills and experience can make a positive contribution to the team.

{direct_contact}

You can find my contact information below:
{contact_info}

Best regards,
{sender_name}`,
    },
    pt: {
        subject: 'Candidatura para {job_title} na {company}',
        body:
`Olá {company},

Me chamo {sender_name} e gostaria de me candidatar à vaga de {job_title}. Acredito que minhas habilidades e experiências podem contribuir positivamente para a equipe.

{direct_contact}

Segue abaixo minhas informações de contato:
{contact_info}

Atenciosamente,
{sender_name}`,
    },
};

export function defaultTemplate(lang = DEFAULT_LANG) {
    return DEFAULTS[lang] || DEFAULTS.pt;
}

// ---- helpers ----
function escapeHtml(s = '') {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function onlyDigits(s = '') {
    return String(s).replace(/\D/g, '');
}

function normalizeUrl(url) {
    if (!url) return null;
    return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

function link(url, label) {
    const u = normalizeUrl(url);
    if (!u) return { html: '', text: '' };
    return {
        html: `<a href="${escapeHtml(u)}" target="_blank" rel="noopener">${label}</a>`,
        text: `${label} (${u})`,
    };
}

function value(v) {
    const s = v == null ? '' : String(v);
    return { html: escapeHtml(s), text: s };
}

// Cargo amigável por área (usado quando a vaga não tem título claro).
const AREA_ROLE = {
    dev: 'Desenvolvedor', qa: 'QA', po: 'Product Owner', data: 'Dados & Analytics',
    design: 'Design/UX', devops: 'DevOps', mobile: 'Desenvolvedor Mobile',
    frontend: 'Desenvolvedor Front-end', backend: 'Desenvolvedor Back-end', fullstack: 'Desenvolvedor Full Stack',
    suporte: 'Analista de Suporte', erp: 'Consultor ERP',
};

/**
 * Tira a marca de gênero do cargo: "Vendedor(a)" vira "Vendedor", "Engenheiro/a de
 * Dados" vira "Engenheiro de Dados". No assunto ela deixa o email com cara de mala
 * direta (relato de pagante, 25/11/2026), e é o nome do cargo, não de quem escreve.
 */
export function semMarcaDeGenero(titulo) {
    return String(titulo || '')
        .replace(/\s?\((?:a|as|o|os|e|es)\)/gi, '')
        .replace(/([a-zà-ú])\/(?:a|as|o|os)(?![a-zà-ú])/gi, '$1')
        .replace(/\s{2,}/g, ' ')
        .trim();
}
const parseAreas = (p) => {
    const v = p?.Areas;
    if (Array.isArray(v)) return v;
    try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
};

// Título da vaga para o email: usa o título real; se for genérico ("Vaga"/vazio),
// deriva da ÁREA DA VAGA → área do usuário → headline → padrão. Evita "Candidatura
// para Vaga". A área da vaga vem antes: com a do usuário, quem marcou dev e QA
// mandava "Desenvolvedor(a)" para vaga de QA (relato no grupo, 09/11/2026).
function niceTitle(job, profile) {
    const raw = semMarcaDeGenero(job.JobTitle);
    if (raw && !/^vaga$/i.test(raw)) return raw;          // título real (mantém "... vaga de teste" do teste)
    const role = AREA_ROLE[job.Area] || AREA_ROLE[parseAreas(profile)[0]];
    if (role) return role;
    const hl = String(profile?.Headline || '').trim();
    if (hl) return hl.slice(0, 60);
    return 'Desenvolvedor';                               // padrão (plataforma é dev-focada)
}

/**
 * Monta o mapa de variáveis a partir do usuário/perfil/vaga.
 * Cada variável tem versões { html, text }.
 */
export function buildVars({ user, profile, job, lang = 'pt' }) {
    const ingles = lang === 'en';
    const p = profile || {};
    const waDigits = onlyDigits(p.Whatsapp || p.Phone || '');
    const waLink = waDigits ? link(`https://wa.me/${waDigits}`, 'WhatsApp') : { html: '', text: '' };

    // Bloco de contato (somente campos preenchidos)
    const contactLinesHtml = [];
    const contactLinesText = [];
    const push = (html, text) => { if (text) { contactLinesHtml.push(html); contactLinesText.push(text); } };
    push(escapeHtml(user.Email), user.Email);
    if (p.Phone) push(escapeHtml(p.Phone), p.Phone);
    const li = link(p.Linkedin, 'LinkedIn');
    const gh = link(p.Github, 'GitHub');
    const pf = link(p.Portfolio, ingles ? 'Portfolio' : 'Portfólio');
    if (li.text) push(li.html, li.text);
    if (gh.text) push(gh.html, gh.text);
    if (pf.text) push(pf.html, pf.text);

    // Frase de contato direto, montada só com o que a pessoa preencheu.
    //
    // O template padrão trazia a frase inteira escrita à mão, com
    // {whatsapp_link} e {linkedin_link} no meio. Quem não preenchia nenhum dos
    // dois mandava para o recrutador: "estou disponível no  ou no ." Não é
    // hipótese, estava acontecendo em produção.
    //
    // Passou a ser uma variável só, que some por inteiro quando não há link
    // nenhum, e que se adapta quando só um dos dois existe.
    const canais = [waLink, li].filter((c) => c.text);
    const juntar = (campo) => canais.map((c) => c[campo]).join(ingles ? ' or ' : ' ou no ');
    const frase = ingles ? "If you'd like to talk to me directly, I'm available on" : 'Caso queira falar comigo diretamente, estou disponível no';
    const direct = canais.length
        ? {
            html: `${frase} ${juntar('html')}.`,
            text: `${frase} ${juntar('text')}.`,
        }
        : { html: '', text: '' };

    return {
        direct_contact: direct,
        job_title: value(niceTitle(job, p)),
        company: value(job.Company || 'a empresa'),
        sender_name: value(user.Name),
        whatsapp_link: waLink,
        linkedin_link: li,
        github_link: gh,
        portfolio: pf,
        contact_info: {
            html: contactLinesHtml.join('<br>'),
            text: contactLinesText.join('\n'),
        },
    };
}

function replaceAll(str, token, val) {
    return str.split(token).join(val);
}

// Markdown simples (texto JÁ escapado): **negrito** e *itálico*
function mdInline(s) {
    return s
        .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
}

/** Renderiza um texto com as variáveis, em HTML e em texto puro. */
export function render(template, vars, { paragraphs = false } = {}) {
    let html = mdInline(escapeHtml(template));
    let text = template;
    for (const [key, v] of Object.entries(vars)) {
        const token = `{${key}}`;
        html = replaceAll(html, token, v.html);
        text = replaceAll(text, token, v.text);
    }

    if (paragraphs) {
        // \n\n+ vira parágrafo (espaçamento sutil); \n simples vira quebra de linha
        //
        // Parágrafo que ficou VAZIO é descartado: uma variável opcional sozinha
        // na linha (como {direct_contact}) vira string vazia quando a pessoa não
        // preencheu o campo, e sem este filtro sobraria um <p></p> no meio do
        // email, ou seja, um buraco branco que ninguém pediu.
        html = html
            .split(/\n{2,}/)
            .filter((p) => p.trim())
            .map((p) => `<p style="margin:0 0 14px;">${p.replace(/\n/g, '<br>')}</p>`)
            .join('');
    } else {
        html = html.replace(/\n/g, '<br>\n');
    }
    // texto puro: remove marcadores de markdown
    text = text.replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/\*([^*\n]+)\*/g, '$1');
    // Mesma limpeza do HTML, na versão em texto: a variável vazia deixa a linha
    // em branco e, com as quebras em volta, vira um vão de três linhas.
    text = text.replace(/\n[ \t]*\n[ \t]*\n+/g, '\n\n').trim();
    return { html, text };
}

/**
 * Renderiza assunto + corpo completos.
 * Retorna { subject, html, text }.
 */
/**
 * A "empresa" é o nome da pessoa que postou? Acontece quando o post não diz a
 * empresa e a extração cai no autor: medido em 09/11/2026, 346 de 2527 vagas
 * recentes. Precisa das DUAS coisas: nome igual ao de quem postou (sozinho pega
 * página de empresa, que posta com o próprio nome) e jeito de nome de pessoa
 * (sozinho marcaria "Wilson Sons" e "Brava Energia").
 */
export function empresaEhQuemPostou(job) {
    const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    return !!job?.AutorNome && norm(job.Company) === norm(job.AutorNome) && pareceNomeDePessoa(job.Company);
}

export function renderEmail({ subjectTemplate, bodyTemplate, user, profile, job, lang = 'pt' }) {
    const vars = buildVars({ user, profile, job, lang });
    let subject = render(subjectTemplate, vars).text.replace(/\s+/g, ' ').trim();
    // "Candidatura para QA na Wesley Macedo": no assunto sai o nome. No corpo fica,
    // porque "Olá Wesley Macedo," cumprimenta quem postou.
    if (empresaEhQuemPostou(job)) {
        const c = String(job.Company).trim();
        subject = subject.replace(` na ${c}`, '').replace(` at ${c}`, '').trim();
    }
    const { html, text } = render(bodyTemplate, vars, { paragraphs: true });
    return {
        subject,
        text,
        html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.65;color:#111;">${html}</div>`,
    };
}
