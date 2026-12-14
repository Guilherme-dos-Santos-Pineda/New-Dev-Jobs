export function scoreClass(score) {
    if (score >= 75) return 'high';
    if (score >= 50) return 'mid';
    return 'low';
}

export function fmtDate(value) {
    if (!value) return '';
    // SQLite retorna "YYYY-MM-DD HH:MM:SS" (UTC) — normaliza para ISO
    const iso = value.includes('T') ? value : value.replace(' ', 'T') + 'Z';
    const d = new Date(iso);
    if (isNaN(d)) return value;
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return 'agora';
    if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

export const SENIORITY_OPTIONS = [
    { value: 'estagio', label: 'Estágio' },
    { value: 'junior', label: 'Júnior' },
    { value: 'pleno', label: 'Pleno' },
    { value: 'senior', label: 'Sênior' },
    { value: 'especialista', label: 'Especialista' },
];

export const REGION_OPTIONS = [
    { value: 'america-norte', label: 'EUA e Canadá' },
    { value: 'europa', label: 'Europa' },
    { value: 'latam', label: 'América Latina' },
    { value: 'asia', label: 'Ásia e Oceania (com Índia e Paquistão)' },
    { value: 'oriente', label: 'Oriente Médio' },
];

export const CONTRACT_OPTIONS = [
    { value: 'clt', label: 'CLT' },
    { value: 'pj', label: 'PJ' },
];

export const MODALITY_OPTIONS = [
    { value: 'remoto', label: 'Remoto' },
    { value: 'hibrido', label: 'Híbrido' },
    { value: 'presencial', label: 'Presencial' },
];

/** Link do WhatsApp a partir do número do perfil. Sem DDI, assume Brasil. */
export function linkWhatsapp(numero) {
    let d = String(numero || '').replace(/\D/g, '');
    if (d.length === 10 || d.length === 11) d = `55${d}`;
    return d.length >= 12 ? `https://wa.me/${d}` : null;
}

// Espelha ALLOWED_STATES (backend/config/profileOptions.js).
export const UF_OPTIONS = [
    { value: 'AC', label: 'AC' }, { value: 'AL', label: 'AL' }, { value: 'AP', label: 'AP' }, { value: 'AM', label: 'AM' }, { value: 'BA', label: 'BA' }, { value: 'CE', label: 'CE' }, { value: 'DF', label: 'DF' },
    { value: 'ES', label: 'ES' }, { value: 'GO', label: 'GO' }, { value: 'MA', label: 'MA' }, { value: 'MT', label: 'MT' }, { value: 'MS', label: 'MS' }, { value: 'MG', label: 'MG' }, { value: 'PA', label: 'PA' },
    { value: 'PB', label: 'PB' }, { value: 'PR', label: 'PR' }, { value: 'PE', label: 'PE' }, { value: 'PI', label: 'PI' }, { value: 'RJ', label: 'RJ' }, { value: 'RN', label: 'RN' }, { value: 'RS', label: 'RS' },
    { value: 'RO', label: 'RO' }, { value: 'RR', label: 'RR' }, { value: 'SC', label: 'SC' }, { value: 'SP', label: 'SP' }, { value: 'SE', label: 'SE' }, { value: 'TO', label: 'TO' },
];

// Área profissional — filtra as vagas pelo cargo (não só skills/senioridade).
// Espelha ALLOWED_AREAS (backend/config/profileOptions.js) e o que
// detectArea() produz (backend/services/classify.js). As tres pontas tem de
// bater: se o backend nao aceitar, o PUT /profile descarta a escolha EM
// SILENCIO e a pessoa passa a receber o feed inteiro sem filtro.
//
// 'dev' e a sobra do classificador (titulo generico: "Desenvolvedor de
// Software", "Tech Lead"). Fica no fim da lista porque nao e o que alguem
// procura primeiro, mas continua escolhivel.
export const AREA_OPTIONS = [
    { value: 'frontend', label: 'Front-end', icone: 'ti-layout-2', desc: 'React, Vue, Angular, HTML/CSS' },
    { value: 'backend', label: 'Back-end', icone: 'ti-server-2', desc: 'Java, .NET, Node, Python, APIs' },
    { value: 'fullstack', label: 'Full-stack', icone: 'ti-stack-2', desc: 'Front e back na mesma vaga' },
    { value: 'mobile', label: 'Mobile', icone: 'ti-device-mobile', desc: 'iOS, Android, Flutter, React Native' },
    { value: 'data', label: 'Dados / IA', icone: 'ti-chart-histogram', desc: 'BI, engenharia de dados, ML' },
    { value: 'devops', label: 'DevOps / Infra / Segurança', icone: 'ti-cloud-cog', desc: 'Cloud, redes, SRE, segurança da informação' },
    { value: 'qa', label: 'QA / Testes', icone: 'ti-bug', desc: 'Testes manuais e automatizados' },
    { value: 'design', label: 'Design / UX', icone: 'ti-palette', desc: 'UI, UX, produto' },
    { value: 'po', label: 'Produto / Projetos', icone: 'ti-clipboard-check', desc: 'PO, scrum master, gerente de projetos' },
    { value: 'erp', label: 'ERP / SAP / CRM', icone: 'ti-building-factory-2', desc: 'SAP, TOTVS, Salesforce, ServiceNow' },
    { value: 'suporte', label: 'Suporte / Service Desk', icone: 'ti-headset', desc: 'Help desk, suporte tecnico, TI' },
    { value: 'dev', label: 'Desenvolvimento (geral)', icone: 'ti-code', desc: 'Nao sei ainda, quero ver de tudo' },
    // Fora de TI: espelha AREAS_FORA_DE_TI (backend/config/areas.js).
    { value: 'adm', label: 'Administrativo / Recepção', icone: 'ti-file-text', desc: 'Assistente e auxiliar administrativo, recepção, secretariado' },
    { value: 'financeiro', label: 'Financeiro / Contábil', icone: 'ti-coin', desc: 'Financeiro, contábil, fiscal, faturamento, crédito' },
    { value: 'rh', label: 'RH / Recrutamento', icone: 'ti-users', desc: 'Recrutamento, DP, benefícios, treinamento' },
    { value: 'vendas', label: 'Vendas / Atendimento', icone: 'ti-message-circle', desc: 'Comercial, inside sales, customer success' },
    { value: 'marketing', label: 'Marketing / Comunicação', icone: 'ti-speakerphone', desc: 'Social media, conteúdo, tráfego, comunicação' },
    { value: 'compras', label: 'Compras / Suprimentos', icone: 'ti-shopping-cart', desc: 'Comprador, analista de compras, suprimentos, supply chain' },
    { value: 'operacoes', label: 'Operações / Logística', icone: 'ti-truck', desc: 'Logística, produção, qualidade, estoque' },
    { value: 'juridico', label: 'Jurídico', icone: 'ti-scale', desc: 'Advocacia, assistente jurídico, estágio em direito' },
    { value: 'engenharia', label: 'Engenharia / Indústria / Manutenção', icone: 'ti-tool', desc: 'Engenharia, obras, manutenção, técnicos, offshore' },
    // Atravessa as outras: AREA_LIDERANCA (backend/config/areas.js), lida pelo título.
    { value: 'lideranca_ti', label: 'Liderança em tecnologia', icone: 'ti-crown', desc: 'Gerência, coordenação, head e C-level de TI' },
    { value: 'lideranca', label: 'Liderança / Gestão (qualquer área)', icone: 'ti-briefcase', desc: 'Gerência, diretoria, C-level, supervisão e coordenação, de TI ou não' },
];

export const LEVEL_OPTIONS = [
    { value: 'estagio', label: 'Estágio' },
    { value: 'junior', label: 'Júnior' },
    { value: 'pleno', label: 'Pleno' },
    { value: 'senior', label: 'Sênior' },
    // "tech lead" e "gerencia" tambem sao NIVEL. Para ver so vagas de lideranca,
    // de qualquer area, existe a area 'lideranca' (lida pelo titulo).
    { value: 'lead', label: 'Tech Lead' },
    { value: 'manager', label: 'Gerência / Head' },
];

// ---- Máscaras de telefone ----
export function maskPhone(v) {
    const d = String(v || '').replace(/\D/g, '').slice(0, 11);
    if (!d) return '';
    if (d.length <= 2) return `(${d}`;
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function maskWhatsapp(v) {
    const d = String(v || '').replace(/\D/g, '').slice(0, 13);
    if (!d) return '';
    const cc = d.slice(0, 2), area = d.slice(2, 4), n = d.slice(4);
    let out = `+${cc}`;
    if (area) out += ` (${area}${area.length === 2 ? ')' : ''}`;
    if (n) out += ` ${n.length > 5 ? `${n.slice(0, 5)}-${n.slice(5)}` : n}`;
    return out;
}

export function normalizeLinkedin(v) {
    const s = String(v || '').trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (/linkedin\.com/i.test(s)) return `https://${s.replace(/^\/+/, '')}`;
    return `https://www.linkedin.com/in/${s.replace(/^@/, '').replace(/^\/+/, '')}`;
}

// ---- Normalização de keywords (espelha o backend) ----
const TECH_CANON = {
    js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript',
    node: 'Node.js', nodejs: 'Node.js', 'node.js': 'Node.js', '.net': '.NET', dotnet: '.NET',
    net: '.NET', 'asp.net': 'ASP.NET', aspnet: 'ASP.NET', 'c#': 'C#', csharp: 'C#', 'c++': 'C++',
    cpp: 'C++', react: 'React', reactjs: 'React', 'react.js': 'React', 'react native': 'React Native',
    next: 'Next.js', nextjs: 'Next.js', 'next.js': 'Next.js', vue: 'Vue', vuejs: 'Vue', angular: 'Angular',
    python: 'Python', py: 'Python', java: 'Java', kotlin: 'Kotlin', swift: 'Swift', flutter: 'Flutter',
    go: 'Go', golang: 'Go', rust: 'Rust', php: 'PHP', laravel: 'Laravel', sql: 'SQL', mysql: 'MySQL',
    postgres: 'PostgreSQL', postgresql: 'PostgreSQL', sqlserver: 'SQL Server', 'sql server': 'SQL Server',
    mongo: 'MongoDB', mongodb: 'MongoDB', redis: 'Redis', firebase: 'Firebase', aws: 'AWS', azure: 'Azure',
    gcp: 'GCP', docker: 'Docker', kubernetes: 'Kubernetes', k8s: 'Kubernetes', git: 'Git', github: 'GitHub',
    gitlab: 'GitLab', jenkins: 'Jenkins', html: 'HTML', css: 'CSS', sass: 'SASS', tailwind: 'Tailwind',
    bootstrap: 'Bootstrap', jquery: 'jQuery', rest: 'REST', graphql: 'GraphQL', api: 'API', spring: 'Spring',
    lit: 'Lit', electron: 'Electron', solr: 'Solr', 'entity framework': 'Entity Framework',
};

export function normalizeKeyword(raw) {
    let s = String(raw || '')
        .replace(/[^\p{L}\p{N}+#./_\- ]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40);
    if (!s) return '';
    return TECH_CANON[s.toLowerCase()] || s;
}

/** Item da lista de bloqueio: email fica inteiro (o de palavra tirava o @), o resto vira palavra. */
export function normalizeBloqueio(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s)) return s.slice(0, 120);
    return normalizeKeyword(raw);
}

// =========================
// Abrir o Gmail do proprio usuario ja preenchido
// =========================
// Usado pelo caminho "enviar por conta propria", que existe para a pessoa
// mandar a candidatura sem precisar conectar o Gmail na plataforma.
//
// A URL e montada AQUI, no navegador, e nao no servidor: assim o endereco do
// recrutador e o corpo do email nao passam a viver em log de servidor so para
// abrir uma aba.
//
// Limite pratico: o Gmail corta URL muito longa e o navegador tambem tem teto.
// Acima de LIMITE_URL a tela cai para "copiar o texto", que sempre funciona.
export const LIMITE_URL = 6000;

export function gmailComposeUrl({ to, subject, body }) {
    const q = new URLSearchParams({ view: 'cm', fs: '1', to: to || '', su: subject || '', body: body || '' });
    return `https://mail.google.com/mail/?${q.toString()}`;
}

// Para quem nao usa o Gmail na web: abre o cliente padrao do sistema.
export function mailtoUrl({ to, subject, body }) {
    const q = new URLSearchParams({ subject: subject || '', body: body || '' });
    return `mailto:${encodeURIComponent(to || '')}?${q.toString()}`;
}
