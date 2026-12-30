// =========================================================================
// Classificação de vaga: ÁREA profissional e SENIORIDADE, a partir do
// título + skills. Módulo isolado (sem dependências de outros serviços) para
// ser usado tanto pelo filtro (jobsQuery) quanto pelo motor de match (matching)
// sem criar import circular.
// =========================================================================

import { postDeCandidato } from './postDeCandidato.js';

const parseArr = (v) => (Array.isArray(v) ? v : (() => { try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; } })());

export function detectLevel(text = '') {
    const t = text.toLowerCase();
    if (/gerente|manager|head\b/.test(t)) return 'manager';
    if (/tech lead|\blead\b|l[íi]der t[ée]cnico|staff|principal/.test(t)) return 'lead';
    if (/especialista|specialist/.test(t)) return 'senior';
    if (/s[êe]nior|senior|\bsr\b/.test(t)) return 'senior';
    if (/pleno|\bpl\b|mid[-\s]?level/.test(t)) return 'pleno';
    if (/j[úu]nior|junior|\bjr\b|entry/.test(t)) return 'junior';
    if (/est[áa]gi|intern|trainee/.test(t)) return 'estagio';
    return null;
}

// Profissões que claramente NÃO são de tecnologia.
//
// O scraper lê posts de recrutador no LinkedIn, e recrutador anuncia de tudo:
// sem esta lista, o feed de um dev recebe "Assistente Operacional de Logística".
// Antes isso caía em 'other', e 'other' nunca era filtrado — a intenção original
// era não perder vaga boa mal classificada, mas o efeito era deixar passar todo
// o ruído.
//
// É testada DEPOIS de todas as áreas de tech, de propósito: assim um título
// híbrido como "Analista de Sistemas Comercial" fica com o lado técnico. Empatar
// a favor de tech é o erro barato — exibir uma vaga duvidosa incomoda, perder uma
// boa custa uma candidatura.
// Prefixos de cargo que aparecem antes da área: "Assistente de RH", "Auxiliar
// Operacional", "Coordenador de Compras". Escrever a lista abaixo presa a
// "analista de X" deixava passar as variantes — e elas são a maioria.
const CARGO = '(?:analista|assistente|auxiliar|coordenador[a]?|supervisor[a]?|encarregad[oa]|gerente|estagi[áa]ri[oa]|jovem aprendiz|t[ée]cnic[oa])';

const NONTECH = new RegExp([
    // administrativo, financeiro e RH
    `${CARGO}s?\\s+(?:de\\s+)?(?:rh|recursos humanos|dp|departamento pessoal)`, 'recursos humanos',
    `${CARGO}s?\\s+operacional`, '\\bauxiliar operacional\\b',
    'cont[áa]bil', '\\bfiscal\\b', 'tribut[áa]ri', 'auditoria', 'tesouraria', 'fp&a',
    'custos industriais', '\\bcontroller\\b', 'faturamento', 'cobran[çc]a',
    'analista administrativ', 'assistente administrativ', 'auxiliar administrativ',
    'secret[áa]ri', 'recep[çc]ionista', '\\bzelador',
    // compras, logística e operações
    'compras', 'suprimentos', 'licita[çc][õo]es', 'almoxarifad', 'log[íi]stic',
    'expedi[çc][ãa]o', 'estoquista', 'armaz[ée]m', 'motorista', 'entregador',
    'facilities', 'manuten[çc][ãa]o predial', 'operador de m[áa]quina',
    // vistos no primeiro run do monitoramento novo (12/10/2026): todos caíam em
    // 'other' e passavam no feed de dev
    'exporta[çc][ãa]o', 'importa[çc][ãa]o', 'transporte', '\\baprendiz\\b',
    // comercial e marketing
    'vendedor', 'representante comercial', 'consultor de vendas', 'analista comercial',
    '\\bsdr\\b', '\\bbdr\\b', 'business development', 'captador','pr[ée][- ]vendas', 'telemarketing', 'social media', 'publicidade',
    'marketing digital', `${CARGO}s?\\s+(?:de\\s+)?marketing`, '\\bredator', 'jornalista',
    'videomaker', 'fot[óo]grafo', `${CARGO}s?\\s+(?:de\\s+)?eventos`, 'customer success',
    // saúde, jurídico e educação
    'psic[óo]log', 'enfermeir', '\\bm[ée]dic[oa]\\b', 'nutricionista', 'fisioterap',
    'dentista', 'farmac[êe]utic', 'jur[íi]dic', 'advogad', 'paralegal',
    'professor', 'docente', 'pedagog', 'int[ée]rprete',
    // engenharias que não são de software
    'engenheir[oa]s? (?:civil|el[ée]tric|mec[âa]nic|de produ[çc][ãa]o|qu[íi]mic|ambiental)',
    'arquitet[oa] (?:e urbanista|de interiores)',
].join('|'));

// Área de tech a partir de um texto. A ORDEM importa: as áreas específicas vêm
// antes do "dev" genérico (ex.: "Engenheiro de Qualidade" é QA, não Dev; um
// "engineer" que sobra cai em Dev). Devolve null quando nada casa.
function areaTech(t) {
    // QA / Testes / Qualidade — inclui as variações em inglês e "engenheiro/analista
    // de qualidade", que senão escorregariam para "dev" por causa do "engineer".
    if (/\bqa\b|quality assurance|quality engineer|\bsdet\b|\btae\b|test(?:s)? engineer|test automation|automation test|\btester\b|testador|analista\s+de\s+testes?|arquitet[oa]s?\s+de\s+testes?|analista\s+de\s+qualidade\s+de\s+software|engenheir[oa]s?\s+de\s+(?:testes?|qualidade)|automa[çc][ãa]o de testes?|testes? automatizad|qualidade de software|gerente de testes|engineer in test|\btesting\b|automatizador de testes|quality analyst/.test(t)) return 'qa';
    // Produto inclui PROJETOS de TI (PM, PMO, analista funcional/de negócios).
    if (/product owner|product manager|\bpo\b|\bpm\b|gerente de produto|gest[ãa]o de produto|scrum master|agilista|agile (?:coach|master)|project manager|program manager|gerente de projetos?|gerente de programas?|\bpmo\b|analista de projetos|coordenador[a]? de projetos|business analyst|analista de neg[óo]cios|analista funcional|product analyst|analista de requisitos|analista de produto|product discovery|it project/.test(t)) return 'po';
    if (/data engineer|engenheir[oa]s?\s+(?:de\s+)?dados|eng\.? (?:de )?dados|mlops|cientista de dados|data scientist|data analyst|analista de dados|business intelligence|\bbi\b|analytics|machine learning|\bml\b|\bdba\b|database administrator|administrador[a]? de banco|banco de dados|data architect|data science|databricks|snowflake|datastage|cloudera|engenharia de dados|migra[çc][ãa]o de dados|power bi|microsoft fabric|governan[çc]a de dados|(?:especialista|consultor[a]?|arquitet[oa]|l[íi]der t[ée]cnic[oa]) (?:\w+ )?(?:em|de) dados|ci[êe]ncia de dados|(?:analista|administrador[a]?|squad leader|l[íi]der|est[áa]gio|estagi[áa]ri[oa]) (?:[a-zà-ú.]+ ){0,2}(?:em|de) dados/.test(t)) return 'data';
    if (/\bux\b|\bui\b|designer|product design|ux\/ui|figma/.test(t)) return 'design';
    // Infra inclui redes e segurança da informação: eram 'other'.
    if (/devops|\bsre\b|site reliability|infraestrutura|cloud engineer|platform engineer|kubernetes|terraform|redes(?! sociais)|\bnetwork|administrador de sistemas|sysadmin|seguran[çc]a (?:da informa|cibern|de redes|ofensiva|defensiva|\/redes)|ciberseg|cyber|security|pentest|devsecops|blue team|red team|infoblox|vulnerab|finops|gest[ãa]o de acessos|\biam\b|servidores|windows server|server administrator|infraestructura|engenheir[oa] de plataforma|openshift|open shift|red hat|\bnube\b|systems? administrator|arquitet[oa] de seguran[çc]a|storage|data ?center|active directory|\biseries\b|\bas\/?400\b|\bdlp\b|micro focus/.test(t)) return 'devops';
    if (/\bios\b|android|flutter|react native|desenvolvedor[a]? mobile|mobile developer|analista mobile/.test(t)) return 'mobile';
    // Dev (genérico) — só depois das áreas específicas. "\bengineer\b" como último
    // recurso cobre "Senior/Staff Engineer" que antes caíam em 'other' e vazavam.
    // "tech lead", "arquiteto de software" e "analista de sistemas" entraram por
    // aparecerem como 'other' nos dados reais: vaga boa escapando da classificação.
    // --- Desenvolvimento, agora dividido em tres ---
    //
    // Antes era um balde so ('dev'): 4714 das 7826 vagas com email. Um dev de
    // front recebia vaga de back, de dados, de tudo, e a queixa real foi "acho
    // pouquissima vaga de front-end" — nao era filtro mal configurado, e que a
    // categoria nao existia.
    //
    // A ORDEM aqui e o que faz funcionar:
    //   1. fullstack primeiro, senao "Full Stack (React/Node)" vira front no
    //      primeiro termo que casar;
    //   2. front e back pelas TECNOLOGIAS, que e como o recrutador escreve
    //      ("Desenvolvedor React", "Dev .NET") muito mais do que "front-end";
    //   3. 'dev' continua existindo como SOBRA, para o titulo generico
    //      ("Desenvolvedor de Software", "Tech Lead"). Nao some com a vaga:
    //      quem escolheu 'dev' no perfil recebe as quatro (ver expandirAreas).
    //
    // Mobile e QA sao testados ANTES disto, entao "React Native" e "Test
    // Engineer" nao caem aqui.
    if (/full[\s-]?stack|\bmern\b|\bmean stack/.test(t)) return 'fullstack';
    if (/front[\s-]?end|\breact\b|reactjs|angular|\bvue\b|vuejs|svelte|next\.?js|\bnuxt\b|\bhtml\b|\bcss\b|\bsass\b|tailwind|\bjavascript\b|\btypescript\b|\bui developer\b|desenvolvedor[a]?\s+web|web(?:site)? development/.test(t)) return 'frontend';
    if (/back[\s-]?end|\.net\b|dotnet|\bc#|\bjava\b|python|\bnode(?:\.?js)?\b|\bphp\b|golang|\bruby\b|\brust\b|c\+\+|spring|django|laravel|\brails\b|\bapis?\b|microservi[cç]os?|microservices/.test(t)) return 'backend';
    // ERP / SAP / CRM: carreira de TI, mas não é desenvolvimento. Antes caía em
    // 'other' ou, pelas skills, em 'backend', e ia parar no feed de dev. Fica
    // DEPOIS de front/back ("Front-end React e Salesforce" é vaga de front) e
    // ANTES do dev genérico ("Salesforce Developer" não é para quem quer Java).
    if (/\bsap\b|\babap\b|fiori|\btotvs\b|protheus|salesforce|servicenow|oracle (?:ebs|e-business|cpq|fusion|hcm|erp|apps|r12|integration)|dynamics 365|\berp\b|siebel|workday|netsuite|\bcpq\b|\bpega\b|\btasy\b|successfactors|\binfor\b|lawson|zendesk|\bmdg\b|master data|qualtrics|consultor[a]? funcional(?! de (?:importa|exporta|com[ée]rcio))|\bdynamics\b|neptune|\bdxp\b/.test(t)) return 'erp';
    if (/desenvolvedor|developer|programador|engenheir[oa]s?\s+de\s+software|software engineer|\bengineer\b|kotlin|swift|tech lead|arquitet[oa] de software|software architect|analista de sistemas|arquitet[oa] (?:\w+ )*?(?:de )?solu[çc]|solutions? architect|arquitet[oa] de integra|integration|desenvolvimento de software|software (?:development )?intern|desarrollador|ingenier[oa] (?:de software|inform[áa]tic)|\bit (?:professional|roles|positions)|multiple (?:it|technology)|appian|outsystems|mulesoft|low[- ]?code|\brpa\b|cobol|mainframe|technical lead|l[íi]der t[ée]cnic[oa]|\btech (?:intern|lead|analyst)|\bsde\b|\bdevs?\b|app development|\bsql\b|tecnologia da informa[çc][ãa]o|analista de desenvolvimento|\bia\b|intelig[êe]ncia artificial|\bai\b|\bllms?\b|(?:qe|technical|sql) architect|systems? analyst|application consultant|engenharia de software|coordenador[a]? de desenvolvimento|engineering manager|arquitect[oa] de soluciones|tech manager|arquitetura de solu[çc]|analista de tecnologia|desenvolvimento de sistemas|an[áa]lise de sistemas|sistemas de informa[çc][ãa]o/.test(t)) return 'dev';
    // Suporte / Service Desk — carreira de TI legítima que caía inteira em 'other'.
    // "de TI" aceita qualquer prefixo de cargo: assistente e auxiliar de TI são
    // tão comuns quanto analista, e escreviam-se só como 'other'.
    if (/service desk|help ?desk|suporte t[ée]cnico|analista de suporte|suporte n[123]\b|(?:analista|assistente|auxiliar|t[ée]cnic[oa])s?\s+(?:de\s+)?ti\b|t[ée]cnic[oa] em inform[áa]tica|infraestrutura de ti|t[ée]cnic[oa] de (?:suporte|inform[áa]tica)|suporte (?:em|de) (?:ti|campo)|\bit support|support (?:specialist|analyst|technician|associate|engineer)|application support|coordenador[a]? de suporte|soporte|(?:gerente|coordenador[a]?|supervisor[a]?) de ti\b|remote support|tier [123]\b|estagi[áa]ri[oa] de ti\b|escalation analyst|microsoft 365|office 365|\bm365\b|copilot|it service manager|google workspace|analista de implanta[çc]/.test(t)) return 'suporte';
    // Nuvem genérica por ÚLTIMO: "Desenvolvedor Java AWS" é back-end, e testar
    // `aws` lá em cima (com o resto de infra) mandava 120 vagas de dev para Infra.
    if (/\bcloud\b|\bnuvem\b|\bazure\b|\baws\b|\bgcp\b|\boci\b|sustenta[çc][ãa]o|linux/.test(t)) return 'devops';
    // Sobras de tech sem área clara: "Oracle" (DBA, PL/SQL, APEX) e "architect"
    // em inglês, que no LinkedIn é quase sempre de TI.
    if (/\boracle\b|pl\/?sql|\barchitect\b/.test(t)) return 'dev';
    // "TI" solto ("Estágio em TI", "Estágio em T.I.", "Vaga de TI"): é de TI,
    // sem dizer qual. Suporte é o destino mais comum desse título.
    if (/\bti\b|\bt\.i\b/.test(t)) return 'suporte';
    return null;
}

/**
 * Classifica a ÁREA/cargo da vaga. O TÍTULO manda; as skills só decidem quando o
 * título não diz nada.
 *
 * POR QUE ESSA HIERARQUIA: a extração de skills erra feio em vaga que não é de
 * tech. Casos reais da base — "Assistente Operacional" (logística) com
 * `[".NET"]`, "Assistente de RH" com `["Go"]`, "Consultor Comercial" com
 * `["REST","Go"]`. Antes o texto era `título + skills` com peso igual, então UMA
 * skill inventada sequestrava a classificação e a vaga de logística virava 'dev'.
 *
 * Ordem: (1) título casa com tech → é tech; (2) título casa com outra profissão →
 * nontech, e skill nenhuma salva; (3) título vago ("Vaga", "Oportunidade") → aí
 * sim as skills decidem; (4) 'other'.
 */
export function detectArea(job) {
    // "Engenheiro(a) de Dados" não casava com "engenheir[oa] de dados": o "(a)"
    // fica no meio. Tirar a marca de gênero antes resolve todas as regras de uma
    // vez, em vez de remendar regex por regex.
    const titulo = String(job.JobTitle || '').toLowerCase().replace(/\((?:a|o|as|os|e|es)\)/g, '');

    const descricao = String(job.Description || '').toLowerCase();

    // Post avisando que a vaga ACABOU ("PROCESSO SELETIVO ENCERRADO", "VAGA
    // FECHADA"): não se oferece. Vai para o mesmo balde do que não entra no
    // feed, porque mandar currículo para vaga fechada é queimar a cota à toa.
    if (VAGA_ENCERRADA.test(descricao.slice(0, 300))) return 'nontech';

    // 0. Indústria que não é software, mesmo com "engineer"/"qualidade" no
    //    título: "Field Engineer - Fluidos de Perfuração", "Offshore
    //    Maintenance Engineer", "Analista de Desenvolvimento Organizacional".
    //    Salvo se o próprio título disser software/sistemas/dados.
    if (FORA_DE_SOFTWARE.test(titulo) && !SINAL_SOFTWARE.test(titulo)) return 'nontech';

    // 1. O título é o sinal confiável.
    const porTitulo = areaTech(titulo);
    // "Designer" sozinho é quase sempre peça de social media de agência. Só é
    // Design/UX se o título ou o post falarem de UX, UI, interface ou produto.
    // Título com vários cargos ("React Developer Intern, Graphic Designer Intern")
    // é reavaliado sem o designer, para o resto decidir.
    if (porTitulo === 'design' && !/\bux\b|\bui\b|produto|product|interface|figma/.test(titulo)
        && !/\bux\b|\bui\b|figma|interface|usabilidade|product design|produto digital/.test(descricao)) {
        return areaTech(titulo.replace(/\b(?:web |graphic |gr[áa]fico )?designers?\b/g, ' ')) || 'nontech';
    }
    if (porTitulo) return porTitulo;

    // 2. Título de outra profissão: skill alucinada não reverte.
    if (NONTECH.test(titulo)) return 'nontech';

    // 3. Título sem informação ("Vaga", "Estamos contratando"): o POST decide.
    //    Se ele não fala de tecnologia, é outra profissão (motorista, condomínio,
    //    construção: todos chegavam com título "Vaga"). Se fala, as skills dizem
    //    a área, mas só as que aparecem escritas no post: a IA inventa skill
    //    como inventava email ("Bobinador" virava back-end com .NET, Go e Rust).
    //    Sem post nenhum não há o que conferir: as skills valem como antes.
    if (tituloVago(titulo)) {
        const skills = parseArr(job.Skills).map(String).filter((s) => s.trim());
        if (!descricao.trim()) return areaTech(`${titulo} ${skills.join(' ')}`.toLowerCase()) || 'other';
        if (!TEXTO_DE_TI.test(descricao)) return 'nontech';
        const confirmadas = skills.filter((s) => descricao.includes(s.toLowerCase().trim()));
        return areaTech(`${titulo} ${confirmadas.join(' ')}`.toLowerCase()) || 'other';
    }

    // 4. Título CLARO que não casou com nenhuma área de tech: é outra profissão.
    //    Antes caía em 'other' (que passa no feed) e o passo 3 rodava para ele
    //    também, ao contrário do que este comentário sempre disse. Medido em
    //    25/10/2026: das ~1150 vagas do monitoramento novo, 510 foram para
    //    'other' (Payroll, Esteticista, Vigia, Soldador...) e "Assistente
    //    Financeiro" virava 'data' porque a IA listou Power BI nas skills.
    //    Lista de profissões não-tech nunca fecha; a de tech é finita.
    return 'nontech';
}

// Indústrias que usam "engenheiro", "qualidade" e "técnico" sem ser software.
// Medido em 25/10/2026: petróleo (Halliburton, offshore), qualidade automotiva
// e de construção civil, e DHO (RH) estavam no feed de dev.
const FORA_DE_SOFTWARE = /offshore|perfura[çc]|drilling|fluidos|petr[óo]le|[óo]leo e g[áa]s|oil (?:and|&) gas|subsea|geolog|geof[íi]s|mec[âa]nic|el[ée]tric|eletr[ôo]nica|mecatr[ôo]nic|constru[çc][ãa]o civil|automotiv|manuten[çc][ãa]o|maintenance|desenvolvimento (?:organizacional|humano)|\bdho\b|designer gr[áa]fic|design gr[áa]fic|suporte fiscal/;
const SINAL_SOFTWARE = /software|sistemas|\bdados\b|\bdata\b|\bti\b|\bit\b|cloud|desenvolvedor|developer|programador|devops|\bsap\b|computador|inform[áa]tica|embarcad|firmware/;
const VAGA_ENCERRADA = /processo seletivo (?:encerrado|finalizado)|vagas? (?:fechada|encerrada|preenchida)s?|inscri[çc][õo]es encerradas/;
// O post fala de tecnologia? Para decidir título vago ("Vaga").
const TEXTO_DE_TI = /\bti\b|vagas ?ti\b|tecnologia da informa|software|desenvolvedor|developer|programador|\bdev\b|devops|\bdados\b|\bdata\b|cloud|sistemas|infraestrutura|front-?end|back-?end|full ?stack|\bqa\b|\bsap\b|\bjava\b|python|\.net\b|react|node|tech lead|\bdba\b|suporte t[ée]cnico|analista de suporte|help ?desk|service desk|\bit (?:help|support|analyst|specialist|manager)/;

// Título que não diz o cargo: aí, e só aí, as skills decidem.
function tituloVago(t) {
    const limpo = t.replace(/[^a-zà-ú ]/gi, ' ').replace(/\s+/g, ' ').trim();
    if (limpo.length < 4) return true;
    // "Analista Júnior", "Especialista Sênior": cargo + nível, sem dizer de quê.
    const semNivel = limpo
        .replace(/\b(?:j[úu]nior|jr|pleno|pl|s[êe]nior|sr|senior|i{1,3}|iv|estagi[áa]ri[oa]|trainee|de|em|da|do)\b/g, ' ')
        .replace(/\b(?:analista|assistente|auxiliar|especialista|consultor[a]?|profissional|coordenador[a]?|l[íi]der)\b/g, ' ')
        .trim();
    if (!semNivel) return true;
    return /^(?:nova |novas )?(?:vagas?|oportunidades?|estamos contratando|contratando|hiring|we are hiring|job|jobs|freela|freelancer|v[áa]rias vagas|vagas abertas|vaga aberta|banco de talentos|intern|internship|est[áa]gio|estagi[áa]ri[oa]|trainee|v[áa]ri[oa]s(?: \w+)?|various(?: \w+)?|multiple(?: \w+)?)(?: aberta| abertas| de emprego| dispon[íi]ve(?:l|is))?$/.test(limpo);
}

/**
 * Normaliza a modalidade da vaga para 'remoto' | 'hibrido' | 'presencial'.
 *
 * A coluna "Modality" vem da extração e chega suja: "remoto", "remote",
 * "híbrido", "hibrido", "remoto, hibrido", "PJ" (que nem é modalidade). Além
 * disso, 54% das vagas não têm o campo — por isso caímos no texto do anúncio,
 * onde "100% remoto" e "home office" aparecem o tempo todo.
 *
 * Devolve null quando não dá para afirmar. Quem chama decide o que fazer com a
 * dúvida; aqui não inventamos.
 */
export function detectModality(job) {
    const campo = String(job.Modality || '').toLowerCase();
    const texto = `${job.JobTitle || ''} ${job.Location || ''} ${job.Description || ''}`.toLowerCase();

    // O campo, quando existe, é o sinal mais forte. Valor múltiplo ("remoto,
    // hibrido") conta como as duas coisas — quem filtra por remoto deve ver.
    const doCampo = new Set();
    if (/remot|home ?office|anywhere/.test(campo)) doCampo.add('remoto');
    if (/h[íi]brid|hybrid/.test(campo)) doCampo.add('hibrido');
    if (/presencial|on ?site|no local/.test(campo)) doCampo.add('presencial');
    if (doCampo.size) return [...doCampo];

    // Sem campo: o texto do anúncio. Híbrido antes de remoto, senão "híbrido com
    // 2 dias remotos" seria lido como remoto puro.
    if (/h[íi]brid|hybrid/.test(texto)) return ['hibrido'];
    if (/100% remot[oa]|totalmente remot[oa]|home ?office|trabalho remoto|fully remote|remote[- ]first|\bremot[oa]s?\b|\bremote\b/.test(texto)) return ['remoto'];
    if (/presencial|no local da empresa|on[- ]?site/.test(texto)) return ['presencial'];

    // Nada escrito sobre modalidade, mas a vaga tem cidade ou bairro ("Guarulhos/SP",
    // "Centro do Rio de Janeiro/RJ"): na prática é presencial. Vaga remota quase
    // sempre diz "remoto". Até 12/11/2026 essas passavam para quem marcou só remoto
    // (relato de usuário: 36 das 70 vagas de um feed de financeiro eram assim).
    const local = String(job.Location || '').trim().toLowerCase();
    if (local && !LOCAL_GENERICO.test(local)) return ['presencial'];
    return null;
}

// Location que não diz onde se trabalha: não serve para concluir "presencial".
const LOCAL_GENERICO = /^(?:-|n\/?a\b|brasil|brazil|br$|remot|home|anywhere|worldwide|global|latam|am[ée]rica|todo o|nacional|qualquer|diversa|v[áa]ria|a definir|indefinid|n[ãa]o (?:informad|definid)|online)/;

export { parseArr };

// =========================
// Classificação PERSISTIDA (colunas derivadas de "Jobs")
// =========================
// Antes, cada requisição de cada usuário reclassificava a base inteira em JS:
// `select * from "Jobs"` (1,5 kB por linha) → filtro em memória. Com 6 mil vagas
// isso já custava ~12 MB e ~1,2 s POR USUÁRIO; com 50 mil vagas e mil usuários a
// conta não fecha em VM nenhuma — muito menos na de 954 MB.
//
// A classificação depende só da vaga, nunca do usuário. Então é calculada UMA vez
// (na inserção) e gravada em "Area"/"Level"/"Mods"/"IsBR", com índice. O filtro
// vira SQL: o banco devolve as dezenas de vagas que interessam em vez de as
// dezenas de milhares que não.
//
// CLASSIFY_VERSION existe porque as regras MUDAM (e vão mudar). Toda linha guarda
// a versão com que foi classificada; `npm run reclassify` reprocessa só as
// defasadas. Sem isso, ajustar o classificador exigiria lembrar de varrer a tabela
// à mão — e o esquecimento seria silencioso: a vaga velha ficaria com a regra
// velha para sempre.
export const CLASSIFY_VERSION = 12; // 12: "vaga remota" (feminino) é remoto, 19/11/2026

const BR_HINT = /brasil|brazil|s[ãa]o paulo|rio de janeiro|belo horizonte|curitiba|porto alegre|bras[íi]lia|fortaleza|recife|salvador|campinas|florian[óo]polis/i;

// Sinais NEGATIVOS. Sem eles, post em espanhol que citava "Brasil" numa lista de
// países (ou só tinha acento) passava como BR: em 25/10/2026, vagas de
// Guadalajara, CDMX, Honduras e Panamá estavam no feed dos usuários.
// Sem .it, .co e .do: "runtalent.it" e "inovan.do" são empresas brasileiras
// (trocadilho com o domínio) e .co é genérico de startup, não só da Colômbia.
const TLD_FORA = /\.(?:ao|mz|mx|ar|cl|pe|uy|ec|bo|py|ve|cr|pa|hn|gt|sv|ni|es|pt|in|uk|de|fr)$/;
const LUGAR_FORA = /m[ée]xico|\bcdmx\b|guadalajara|monterrey|quer[ée]taro|costa rica|panam[áa]|honduras|guatemala|el salvador|nicar[áa]gua|colombia|bogot[áa]|medell[íi]n|per[úu]\b|(?<!faria )\blima\b|chile|argentina|buenos aires|uruguay|montevideo|ecuador|venezuela|espa[ñn]a|madrid|barcelona|portugal|lisboa|\bindia\b|bangalore|hyderabad|united states|\busa\b/i;
// Palavras que só existem em espanhol (as que coincidem com o português,
// como "requisitos", não contam).
const ESPANHOL = /\b(?:experiencia|vacante|postula|postúlate|ofrecemos|conocimientos|inglés|empresa líder|sueldo|prestaciones|desarrollador|ingeniero|trabajo|años de)\b/gi;
const PORTUGUES = /\b(?:experiência|vaga|currículo|oferecemos|conhecimentos|inglês|salário|benefícios|desenvolvedor|engenheiro|trabalho|anos de)\b/gi;

// Palavras de anúncio que só existem em português. Uma lista curta deixava vaga
// brasileira sem cidade no texto cair como gringa.
const VAGA_EM_PORTUGUES = /\b(?:vagas?|currículo|contratando|desenvolvedor|oportunidade|experiência|conhecimentos?|atuação|benefícios|engenheiro)\b/i;
// Outros países de língua portuguesa: o post é em português, mas a vaga é de fora.
const DE_FORA_EM_PORTUGUES = /portugal|lisboa|oeiras|cascais|coimbra|sénior|angola|luanda|moçambique|maputo/i;

// Recrutador escreve com letra estilizada (𝗢𝗣𝗢𝗥𝗧𝗨𝗡𝗜𝗗𝗔𝗗𝗘), que nenhuma regra
// lê. Sem isto o post em português virava "gringa": medido em 07/11/2026.
const legivel = (s) => String(s || '').normalize('NFKC');

/** Post escrito em espanhol. Quem quer gringa quer inglês: reclamaram do México. */
export function vagaEmEspanhol(job) {
    const desc = legivel(job.Description);
    const es = (desc.match(ESPANHOL) || []).length;
    return es >= 2 && es > (desc.match(PORTUGUES) || []).length;
}

const SEM_ENDERECO = /\S+@\S+|https?:\/\/\S+/g;

/** Contratos que a vaga cita, em ['clt', 'pj']. Vazio: o post não diz. */
export function contratoDaVaga(job) {
    const texto = legivel(`${job.JobTitle || ''} ${job.Description || ''}`).replace(SEM_ENDERECO, ' ');
    return [
        /\bclt\b/i.test(texto) && 'clt',
        /\bpj\b|pessoa jur[íi]dica/i.test(texto) && 'pj',
    ].filter(Boolean);
}

// Sigla de estado americano depois da vírgula: "Birmingham, AL" é EUA.
const ESTADO_EUA = /,\s*(?:al|ak|az|ar|ca|co|ct|de|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy)\b/i;

const LUGARES_DA_REGIAO = {
    'america-norte': /united states|estados unidos|\bnyc\b|\busa?\b|\bu\.s\.a?\b|new york|san francisco|california|texas|seattle|boston|chicago|north carolina|florida|atlanta|canada|toronto|vancouver|ontario|montreal/i,
    europa: /united kingdom|reino unido|\buk\b|london|manchester|england|scotland|ireland|dublin|portugal|lisboa|lisbon|oeiras|cascais|germany|berlin|munich|france|paris|spain|espa[ñn]a|madrid|barcelona|netherlands|amsterdam|italy|poland|europe|europa/i,
    latam: /m[ée]xico|cdmx|guadalajara|monterrey|quer[ée]taro|colombia|col[ôo]mbia|bogot[áa]|medell[íi]n|chile|argentina|buenos aires|per[úu]\b|\blima\b|latam|uruguay|montevideo|ecuador|equador|venezuela|costa rica|panam[áa]|honduras|guatemala/i,
    asia: /\bindia\b|bangalore|bengaluru|hyderabad|mumbai|delhi|\bpune\b|chennai|noida|gurgaon|gurugram|kolkata|ahmedabad|vadodara|\bncr\b|indore|mohali|jaipur|coimbatore|\bsurat\b|prayagraj|rajasthan|punjab|uttar pradesh|tamil nadu|madhya pradesh|gujarat|kerala|maharashtra|pakistan|lahore|karachi|islamabad|sri lanka|singapore|malaysia|indonesia|jakarta|nepal|bangladesh|vietnam|h[àa] n[ộo]i|philippines|australia|melbourne|sydney|new zealand/i,
    oriente: /dubai|\buae\b|abu dhabi|saudi|riyadh|qatar|doha|kuwait|bahrain/i,
};
const DOMINIO_DA_REGIAO = {
    in: 'asia', pk: 'asia', uk: 'europa', pt: 'europa', de: 'europa', fr: 'europa', es: 'europa', ie: 'europa',
    mx: 'latam', ar: 'latam', cl: 'latam', pe: 'latam', uy: 'latam', ec: 'latam', ae: 'oriente', sa: 'oriente', qa: 'oriente',
    us: 'america-norte', ca: 'america-norte',
};

/**
 * Regiões da vaga de fora do Brasil. Vazio: não dá para saber.
 *
 * Lê o campo de local e, sem ele, o domínio do email. Não lê o post: citar a sede
 * em Londres não faz a vaga ser em Londres, e erro aqui esconderia vaga.
 */
export function regioesDaVaga(job) {
    const local = legivel(job.Location);
    const achadas = Object.keys(LUGARES_DA_REGIAO).filter((r) => LUGARES_DA_REGIAO[r].test(local));
    if (ESTADO_EUA.test(local) && !achadas.includes('america-norte') && !LUGARES_DA_REGIAO.asia.test(local)) achadas.unshift('america-norte');
    if (achadas.length || local) return achadas;
    const fim = String(job.Email || '').split(/[,;\s]/)[0].split('.').pop().toLowerCase();
    return DOMINIO_DA_REGIAO[fim] ? [DOMINIO_DA_REGIAO[fim]] : [];
}

// ===== Vaga que exige estar nos EUA ou no Canadá (14/12/2026) =====
// O robô dos EUA (teste do dono) traz muita vaga presencial ou que pede
// cidadania, green card ou visto. Mandar currículo daqui para ela gasta cota e
// queima o Gmail de quem envia. Só recebe quem marcou no perfil que pode
// trabalhar lá (PodeTrabalharEUA). Vaga remota passa só se disser que aceita
// gente de fora: "Remote" sozinho nos EUA quase sempre quer dizer "morando lá".
const LOCAL_EUA_NO_TEXTO = /(?:\b[A-Z][a-z]+(?: [A-Z][a-z]+)?,\s?(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b|\bUnited States\b|\bUSA\b|\bU\.S\.A?\b)/;
const ACEITA_DE_FORA = /\b(?:anywhere|worldwide|world-wide|globally|any country|any location|latam|latin america|south america|brazil|brasil|international candidates|outside (?:of )?the (?:us|u\.s\.|united states))\b/i;

/** A vaga é dos EUA ou do Canadá? Lê o local e, sem ele, o texto. Vaga do Brasil nunca. */
export function vagaDaAmericaDoNorte(job) {
    if (!job || job.IsBR === true) return false;
    const regioes = regioesDaVaga(job);
    if (regioes.length) return regioes.includes("america-norte");
    return LOCAL_EUA_NO_TEXTO.test(legivel(`${job.JobTitle || ""} ${job.Description || ""}`));
}

/** Só serve para quem mora ou pode trabalhar nos EUA/Canadá. */
export function exigeEstarNosEUA(job) {
    if (!vagaDaAmericaDoNorte(job)) return false;
    // detectModality devolve uma lista: sem "remoto" nela, é presencial ou híbrida.
    const mod = detectModality(job) || [];
    if (!mod.includes("remoto") && (mod.includes("presencial") || mod.includes("hibrido"))) return true;
    const texto = legivel(`${job.JobTitle || ""} ${job.Location || ""} ${job.Description || ""}`);
    return !ACEITA_DE_FORA.test(texto);
}

const INGLES = /\b(?:the|and|with|for|you|your|we|our|experience|looking|hiring|role|team|skills|years|developer|engineer|remote|must|will|have|apply)\b/gi;

/**
 * Em que idioma vai o email: inglês só para vaga de fora do Brasil escrita em
 * inglês. Vaga de Portugal ou em português segue em português. Relato de
 * 10/11/2026: o modelo em inglês não existia e todo envio saía em português.
 */
export function idiomaDaVaga(job) {
    if (job?.IsBR === true || (job?.IsBR == null && jobIsBR(job || {}))) return 'pt';
    const texto = legivel(`${job?.JobTitle || ''} ${job?.Description || ''}`);
    const en = (texto.match(INGLES) || []).length;
    const pt = (texto.match(PORTUGUES) || []).length;
    return en > pt ? 'en' : 'pt';
}

/** Heurística de país da vaga (mesma lógica do scraper). */
export function jobIsBR(job) {
    const dom = (job.Email || '').split('@')[1]?.toLowerCase() || '';
    if (dom.endsWith('.br')) return true;
    const local = String(job.Location || '');
    if (BR_HINT.test(local) || /\/(?:sp|rj|mg|rs|pr|sc|ba|pe|ce|df|go|es)\b/i.test(local)) return true;
    // "(SP)" e "-SP" só depois de descartar lugar de fora: "Lima - PE" é Peru.
    if (!LUGAR_FORA.test(local) && /[(\-–]\s?(?:sp|rj|mg|rs|pr|sc|ba|pe|ce|df|go|es)\b/i.test(local)) return true;
    // abler.in é plataforma de vagas brasileira: o domínio não diz o país.
    if (TLD_FORA.test(dom) && !dom.endsWith('abler.in')) return false;
    if (LUGAR_FORA.test(local) && !BR_HINT.test(local)) return false;
    const desc = legivel(job.Description);
    const es = (desc.match(ESPANHOL) || []).length;
    const pt = (desc.match(PORTUGUES) || []).length;
    if (es > pt) return false;
    const text = `${local} ${legivel(job.JobTitle)} ${desc}`;
    if (BR_HINT.test(text)) return true;
    if (DE_FORA_EM_PORTUGUES.test(text)) return false;
    return /[ãõçáéíóúâê]/i.test(desc) && VAGA_EM_PORTUGUES.test(text);
}

/**
 * Tudo o que dá para saber da vaga sem conhecer o usuário. É o que vai para as
 * colunas derivadas — e o que o SQL passa a filtrar.
 */
/**
 * Nível da vaga: o TÍTULO manda, a descrição só decide quando o título não diz.
 * Lendo título + descrição juntos, bastava o post citar "estagiário" em algum
 * canto (ou "reporta ao gerente") para "Consultor SAP" e "Salesforce Developer"
 * virarem estágio: das 19 vagas de estágio de outubro/2026, mais da metade era
 * isso. Usada pelo SQL (via classifyJob) E pelo passesFilters.
 */
export function nivelDaVaga(job) {
    const doTitulo = detectLevel(String(job.JobTitle || ''));
    if (doTitulo) return doTitulo;
    const desc = String(job.Description || '');
    const daDescricao = detectLevel(desc);
    // Estágio pela descrição só se o post ANUNCIA estágio logo no começo. Post de
    // curadoria lista dez vagas e cita "estágio" numa delas: sem isto,
    // "Salesforce Developer" e "Consultor SAP" saíam como estágio.
    if (daDescricao === 'estagio' && !/est[áa]gi|\bintern|trainee/i.test(desc.slice(0, 250))) return null;
    return daDescricao;
}

/** Marca gravada em "AiClassification" quando o admin tira a vaga do feed. */
export const REMOVIDA_PELO_ADMIN = 'removida-admin';

// O feed relê a mesma vaga para cada pessoa: a resposta fica guardada por objeto.
const candidatos = new WeakMap();

/**
 * Não é vaga: o admin tirou, ou o post é de alguém PROCURANDO emprego. Vale na
 * leitura, então pega o que já estava na base sem reclassificar tudo.
 */
export function naoEVaga(job) {
    if (job.AiClassification === REMOVIDA_PELO_ADMIN) return true;
    if (!candidatos.has(job)) candidatos.set(job, postDeCandidato(job.Description));
    return candidatos.get(job);
}

/**
 * Área FINAL da vaga: a decisão humana vence a regra. Sem isto, a próxima
 * reclassificação (todo CLASSIFY_VERSION novo) devolveria ao feed o que o admin
 * tirou. Usada pelo SQL (via classifyJob) E pelo passesFilters, senão os dois
 * filtros divergem.
 */
export function areaDaVaga(job) {
    return naoEVaga(job) ? 'nontech' : detectArea(job);
}

// Fora de TI, mas sem público aqui: continua sem aparecer para ninguém. Testada
// antes das áreas porque "Enfermeira de Atendimento" tem palavra de outra área no
// título. Engenharia, manutenção e os ofícios da indústria saíram daqui em
// 11/11/2026: viraram a área 'engenharia' (~300 vagas em 60 dias).
const OUTRA_PROFISSAO = /enferm|m[ée]dic[oa]|psic[óo]log|nutri[çc]|nutricion|fisioterap|dentist|odonto|farmac|biom[ée]d|veterin|motorista|vigia|vigilante|porteir|zelador|limpeza|cozinh|gar[çc]on|professor|pedagog|instrutor|esteticista|pedreiro|costureir/;

// Engenharia que não é de software, indústria e manutenção. Só chega aqui o que
// detectArea já disse que não é TI, então "arquitet" e "engenh" não pegam vaga de software.
const ENGENHARIA = /engenh|ingenier|arquitet|urbanis|manuten[çc][ãa]o|maintenance|mec[âa]nic|mecatr|eletric|el[ée]tric|eletromec|eletrot[ée]c|eletr[ôo]nic|soldador|caldeir|montador|serralheir|torneiro|offshore|subsea|marinheiro|oficial de (?:m[áa]quinas|n[áa]utica|conv[ée]s)|perfura[çc]|drilling|petr[óo]le|[óo]leo e g[áa]s|obras|constru[çc][ãa]o|\bcivil\b|industrial|automa[çc][ãa]o|instrumenta[çc]|projetista|desenhista|cadista|seguran[çc]a do trabalho|\bsesmt\b|\bq?hse\b|predial|inspetor|inspe[çc][ãa]o|laborat[óo]ri|qu[íi]mic|ambiental|meio ambiente|geoprocess|topograf|geolog|minera[çc]|\brov\b|biog[áa]s|t[ée]cnic[oa] (?:de |em )?(?:campo|refrigera|edifica|processos)|field service/;

const AREAS_DO_TITULO = [
    // Antes das outras: "Advogado Trabalhista Comercial" é jurídico, não vendas.
    ['juridico', /advog|jur[íi]dic|\bdireito\b|paralegal|contencioso|societ[áa]rio|\blegal counsel\b|\blegal\b/],
    ['marketing', /marketing|\bcrm\b|e-?commerce|de cria[çc][ãa]o|\bm[íi]dias?\b|social media|conte[úu]do|copywrit|tr[áa]fego|branding|\bcomunica[çc][ãa]o\b|communications|\bgrowth\b|publicidade|\bseo\b/],
    ['vendas', /vendas|vendedor|comercial|\bsales\b|account exec|account manager|key account|business develop|gerente de contas|executivo de contas|customer success|sucesso do cliente|atendimento|\bsdr\b|\bbdr\b|representante|telemarketing|call center|atendente|de neg[óo]cios/],
    // RH, financeiro e administrativo eram uma área só até 11/11/2026: quem queria
    // financeiro recebia recepcionista e RH (relato de usuário). Nessa ordem: "Auxiliar
    // Administrativo de RH" é RH e "Assistente Administrativo Financeiro" é financeiro.
    ['rh', /recursos humanos|\brh\b|\bhr\b|recrutador|recrutamento|talent|human resources|\bpeople\b|departamento pessoal|\bdp\b|payroll|folha de pagamento|benef[íi]cios|\bdho\b|desenvolvimento (?:organizacional|humano)|treinamento|remunera[çc]|headhunter|business partner/],
    ['financeiro', /financeir|fp&a|faturamento|contas a (?:pagar|receber)|cont[áa]bil|contador|contabilidade|contable|fiscal|tribut|controladoria|controller|tesour|cr[ée]dito|cobran[çc]a|auditor|custos|controles internos|\bsox\b|investiment|banc[áa]ri/],
    // Compras e suprimentos (19/11/2026): antes de administrativo ("Assistente Administrativo de
    // Compras") e de engenharia ("Engenheiro de Suprimentos"); antes era parte de operações.
    ['compras', /compras|comprador|suprimentos|procurement|sourcing|\bbuyer\b|purchas|supply chain|\bsupply\b/],
    ['adm', /administrativ|administra[çc][ãa]o|escrit[óo]rio|contratos|facilities|secret[áa]ri|recep[çc]|licita[çc]|back ?office/],
    // Antes de operações: "Engenheiro de Produção" e "Planejamento de Manutenção" são daqui.
    ['engenharia', ENGENHARIA],
    ['operacoes', /opera[çc][õo]es|operacional|operations|log[íi]stic|supply|compras|comprador|produ[çc][ãa]o|almoxarif|estoque|\bprocessos\b|expedi[çc][ãa]o|suprimentos|qualidade|planejamento|importa[çc]|exporta[çc]|\bpcp\b|empilhadeira|conferente|estoquista|repositor/],
];

/**
 * A qual área de FORA de TI esta vaga pertence, ou null. Teste aberto em
 * 03/11/2026: o robô já traz ~37 vagas destas por dia dos mesmos recrutadores, e
 * elas iam para o lixo.
 *
 * NÃO muda o `Area` gravado, que segue 'nontech' de propósito: destaques, admin,
 * prioridade dos robôs e contagens de "vagas de TI" continuam certos sem tocar
 * neles. Só o feed de quem MARCOU a área olha para isto (config/areas.js).
 *
 * Só pelo título: "Vaga" sozinha fica de fora, porque sem saber o cargo não dá
 * para dizer a quem serve.
 */
export function areaForaDeTI(job) {
    if (naoEVaga(job)) return null;
    if (detectArea(job) !== 'nontech') return null;
    if (VAGA_ENCERRADA.test(String(job.Description || '').toLowerCase().slice(0, 300))) return null;
    const titulo = String(job.JobTitle || '').toLowerCase().replace(/\((?:a|o|as|os|e|es)\)/g, '');
    if (OUTRA_PROFISSAO.test(titulo)) return null;
    return AREAS_DO_TITULO.find(([, regra]) => regra.test(titulo))?.[0] ?? null;
}

// =========================
// Liderança (área opt-in, 14/12/2026, pedido do dono)
// =========================
// Gerência, diretoria, C-level, supervisão e coordenação, de QUALQUER área (TI ou
// não). Não é coluna gravada: lê o título na hora, como `areaForaDeTI`, então não
// precisa de migration nem de CLASSIFY_VERSION. Fica de fora o que tem "manager" no
// nome e não lidera gente (produto, projeto, contas, comunidade), o diretor de arte
// e o tech lead (é cargo técnico). Só o título conta: a descrição cita "reporta ao
// gerente" em metade das vagas.
const LIDERANCA = /\b(?:gerente|gerencia|diretor|diretora|diretoria|director|superintendente|supervisor|supervisora|supervisao|coordenador|coordenadora|coordenacao|vice[- ]?presidente|vice[- ]?president|\bvp\b|ceo|cto|cfo|coo|cio|cmo|cpo|chro|ciso|c[- ]level|chief|manager|head\b(?!\s*-?\s*hunt)|lider(?!\s+tecnic)|team lead(?:er)?)\b/;
const NAO_E_LIDERANCA = /product manager|experience manager|project manager|program(?:me)? manager|account manager|key account|community manager|social media|customer success manager|office manager|case manager|gerente de (?:contas?|projetos?|produtos?|programas?|relacionamento)|diretor[a]? de (?:arte|fotografia|cena|criacao)|art director|creative director|headhunter|tech lead|lider tecnic|scrum/;

function tituloSemAcento(titulo) {
    return String(titulo || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\((?:a|o|as|os|e|es)\)/g, '');
}

/** É vaga de liderança (gerência, diretoria, C-level, supervisão, coordenação)? */
export function vagaDeLideranca(job) {
    if (!job || naoEVaga(job)) return false;
    const t = tituloSemAcento(job.JobTitle);
    if (!LIDERANCA.test(t) || NAO_E_LIDERANCA.test(t)) return false;
    if (VAGA_ENCERRADA.test(String(job.Description || '').toLowerCase().slice(0, 300))) return false;
    // Saúde, ensino, limpeza... seguem sem público aqui, liderança ou não.
    if (OUTRA_PROFISSAO.test(String(job.JobTitle || '').toLowerCase()) || OUTRA_PROFISSAO.test(t)) return false;
    return true;
}

export function classifyJob(job) {
    return {
        area: areaDaVaga(job),
        level: nivelDaVaga(job),
        mods: detectModality(job), // array ou null ("não dá para afirmar")
        isBR: jobIsBR(job),
        version: CLASSIFY_VERSION,
    };
}
