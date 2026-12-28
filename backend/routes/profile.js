import { Router } from 'express';
import multer from 'multer';
import sql from '../lib/sql.js';
import { requireAuth } from '../middleware/auth.js';
import { ALLOWED_AREAS, ALLOWED_LEVELS, ALLOWED_MODALITIES, ALLOWED_CONTRACTS, ALLOWED_REGIONS, ALLOWED_STATES } from '../config/profileOptions.js';
import { parseLinkedInText } from '../services/linkedinParser.js';
import { pdfToText, pdfTemTexto } from '../services/pdfText.js';
import { normalizeList, normalizeDomain, normalizeBloqueio } from '../services/normalize.js';
import { uploadCv, removeCv } from '../lib/cvStorage.js';
import { invalidateMatches } from '../services/jobsQuery.js';
import { esquecerVagasPorLink } from '../services/vagasPorLink.js';
import { sugestoesDePerfil, aplicarSugestao, esquecerSugestoes, ofertaSoRecentes, ligarSoRecentes, contarPeloSalario } from '../services/ampliarPerfil.js';

const router = Router();

const parseArr = (v) => (Array.isArray(v) ? v : (() => { try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; } })());

async function getProfile(userId) {
    const [p] = await sql`select * from "Profiles" where "UserId" = ${userId}`;
    return p;
}

const EMPTY_PROFILE = {
    Skills: [], Seniority: null, Modality: null, SalaryMin: null, SalaryMax: null,
    Headline: null, Phone: null, Whatsapp: null, Linkedin: null, Github: null, Portfolio: null,
    RequiredKeywords: [], BlockedWords: [], BlockedDomains: [], Levels: [], Modalities: [], Areas: [],
    StrictLevel: false, PostingDays: null, Region: 'br', States: [], Cities: [], ShowPcd: false, PodeTrabalharEUA: false, StrictModality: false, StrictSalary: false, Contracts: [], Regions: [],
};

let temColunaContratos = false;

/** A coluna vem da migration 0022. Sem ela o resto do perfil salva normalmente. */
async function gravaContratos(userId, contratos) {
    if (!temColunaContratos) {
        const [c] = await sql`
            select 1 from information_schema.columns
            where table_name = 'Profiles' and column_name = 'Contracts'`;
        temColunaContratos = !!c;
    }
    if (temColunaContratos) await sql`update "Profiles" set "Contracts" = ${sql.json(contratos)} where "UserId" = ${userId}`;
}

let temColunaRegioes = false;

/** A coluna vem da migration 0023. Sem ela o resto do perfil salva normalmente. */
async function gravaRegioes(userId, regioes) {
    if (!temColunaRegioes) {
        const [c] = await sql`
            select 1 from information_schema.columns
            where table_name = 'Profiles' and column_name = 'Regions'`;
        temColunaRegioes = !!c;
    }
    if (temColunaRegioes) await sql`update "Profiles" set "Regions" = ${sql.json(regioes)} where "UserId" = ${userId}`;
}

async function upsertProfile(userId, f) {
    await sql`
        insert into "Profiles" ("UserId", "Skills", "Seniority", "Modality", "SalaryMin", "SalaryMax", "Headline",
            "Phone", "Whatsapp", "Linkedin", "Github", "Portfolio",
            "RequiredKeywords", "BlockedWords", "BlockedDomains", "Levels", "Modalities", "Areas", "StrictLevel", "PostingDays", "Region", "States", "Cities", "ShowPcd", "StrictModality", "PodeTrabalharEUA", "StrictSalary", "UpdatedAt")
        values (${userId}, ${sql.json(f.Skills)}, ${f.Seniority}, ${f.Modality}, ${f.SalaryMin}, ${f.SalaryMax}, ${f.Headline},
            ${f.Phone}, ${f.Whatsapp}, ${f.Linkedin}, ${f.Github}, ${f.Portfolio},
            ${sql.json(f.RequiredKeywords)}, ${sql.json(f.BlockedWords)}, ${sql.json(f.BlockedDomains)},
            ${sql.json(f.Levels)}, ${sql.json(f.Modalities)}, ${sql.json(f.Areas || [])}, ${f.StrictLevel}, ${f.PostingDays}, ${f.Region || 'br'},
            ${sql.json(f.States)}, ${sql.json(f.Cities)}, ${f.ShowPcd}, ${f.StrictModality}, ${!!f.PodeTrabalharEUA}, ${!!f.StrictSalary}, now())
        on conflict ("UserId") do update set
            "Skills" = excluded."Skills", "Seniority" = excluded."Seniority", "Modality" = excluded."Modality",
            "SalaryMin" = excluded."SalaryMin", "SalaryMax" = excluded."SalaryMax", "Headline" = excluded."Headline",
            "Phone" = excluded."Phone", "Whatsapp" = excluded."Whatsapp", "Linkedin" = excluded."Linkedin",
            "Github" = excluded."Github", "Portfolio" = excluded."Portfolio",
            "RequiredKeywords" = excluded."RequiredKeywords", "BlockedWords" = excluded."BlockedWords",
            "BlockedDomains" = excluded."BlockedDomains", "Levels" = excluded."Levels", "Modalities" = excluded."Modalities",
            "Areas" = excluded."Areas", "StrictLevel" = excluded."StrictLevel", "PostingDays" = excluded."PostingDays", "Region" = excluded."Region",
            "States" = excluded."States", "Cities" = excluded."Cities", "ShowPcd" = excluded."ShowPcd", "StrictModality" = excluded."StrictModality", "PodeTrabalharEUA" = excluded."PodeTrabalharEUA", "StrictSalary" = excluded."StrictSalary", "UpdatedAt" = now()`;

    await gravaContratos(userId, f.Contracts || []);
    await gravaRegioes(userId, f.Regions || []);

    // Skills, região, palavras bloqueadas e senioridade decidem o que passa em
    // passesFilters — o memo do getMatches precisa cair junto com a alteração.
    invalidateMatches(userId);
    esquecerVagasPorLink(userId);
    esquecerSugestoes(userId);
}

async function setCv(userId, cvPath, cvName) {
    await sql`update "Profiles" set "CvPath" = ${cvPath}, "CvName" = ${cvName}, "UpdatedAt" = now() where "UserId" = ${userId}`;
}

function publicProfile(p) {
    if (!p) return null;
    return {
        skills: parseArr(p.Skills),
        seniorities: parseArr(p.Levels),
        modalities: parseArr(p.Modalities),
        areas: parseArr(p.Areas),
        salaryMin: p.SalaryMin,
        salaryMax: p.SalaryMax,
        headline: p.Headline,
        phone: p.Phone,
        whatsapp: p.Whatsapp,
        linkedin: p.Linkedin,
        github: p.Github,
        portfolio: p.Portfolio,
        requiredKeywords: parseArr(p.RequiredKeywords),
        blockedWords: parseArr(p.BlockedWords),
        blockedDomains: parseArr(p.BlockedDomains),
        strictLevel: !!p.StrictLevel,
        postingDays: p.PostingDays,
        region: p.Region || 'br',
        states: parseArr(p.States),
        cities: parseArr(p.Cities),
        showPcd: !!p.ShowPcd,
        podeTrabalharEUA: !!p.PodeTrabalharEUA,
        strictModality: !!p.StrictModality,
        strictSalary: !!p.StrictSalary,
        contracts: parseArr(p.Contracts),
        // Sem a coluna (migration 0022) a tela esconde o campo.
        contratoLigado: p.Contracts !== undefined,
        regions: parseArr(p.Regions),
        // Sem a coluna (migration 0023) a tela esconde o campo.
        regiaoLigada: p.Regions !== undefined,
        cvName: p.CvName,
        hasCv: !!p.CvPath,
        // Nome no seletor de perfis (segundo perfil, perfis.js). Vazio = automático.
        nome: p.PerfilNome ?? p.Nome ?? null,
        updatedAt: p.UpdatedAt,
    };
}

// Upload em memória — o CV vai para o Supabase Storage (bucket "cvs").
const pdfFilter = (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('Apenas arquivos PDF são aceitos'));
};
const uploadCvMem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: pdfFilter });
const uploadMem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 }, fileFilter: pdfFilter });

const toArr = (v) => (Array.isArray(v) ? v.map((s) => String(s).trim()).filter(Boolean) : []);

// GET /api/profile
router.get('/', requireAuth, async (req, res) => {
    res.json({ profile: publicProfile(await getProfile(req.user.Id)) });
});

/** O corpo do PUT validado e normalizado. O segundo perfil (routes/perfis.js) usa o mesmo. */
export function camposDoPerfil(b = {}) {
    const filterAllowed = (v, allowed) => toArr(v).map((x) => x.toLowerCase()).filter((x) => allowed.includes(x));
    return {
        ...EMPTY_PROFILE,
        Skills: normalizeList(b.skills),
        SalaryMin: Number.isFinite(+b.salaryMin) && b.salaryMin !== '' ? Math.round(+b.salaryMin) : null,
        SalaryMax: Number.isFinite(+b.salaryMax) && b.salaryMax !== '' ? Math.round(+b.salaryMax) : null,
        Headline: b.headline ? String(b.headline).replace(/[<>]/g, '').slice(0, 120) : null,
        Phone: b.phone ? String(b.phone).slice(0, 30) : null,
        Whatsapp: b.whatsapp ? String(b.whatsapp).slice(0, 30) : null,
        Linkedin: b.linkedin ? String(b.linkedin).slice(0, 200) : null,
        Github: b.github ? String(b.github).slice(0, 200) : null,
        Portfolio: b.portfolio ? String(b.portfolio).slice(0, 200) : null,
        RequiredKeywords: normalizeList(b.requiredKeywords),
        BlockedWords: normalizeList(b.blockedWords, normalizeBloqueio),
        BlockedDomains: normalizeList(b.blockedDomains, normalizeDomain),
        Levels: filterAllowed(b.seniorities, ALLOWED_LEVELS),
        Modalities: filterAllowed(b.modalities, ALLOWED_MODALITIES),
        Areas: filterAllowed(b.areas, ALLOWED_AREAS),
        StrictLevel: !!b.strictLevel,
        PostingDays: Number.isInteger(+b.postingDays) && +b.postingDays > 0 ? +b.postingDays : null,
        Region: ['intl', 'ambos'].includes(b.region) ? b.region : 'br',
        States: toArr(b.states).map((x) => x.toUpperCase()).filter((x) => ALLOWED_STATES.includes(x)),
        Cities: [...new Set(toArr(b.cities).map((x) => x.replace(/[<>]/g, '').slice(0, 60)))].slice(0, 20),
        ShowPcd: !!b.showPcd,
        PodeTrabalharEUA: !!b.podeTrabalharEUA,
        StrictModality: !!b.strictModality,
        StrictSalary: !!b.strictSalary,
        Contracts: filterAllowed(b.contracts, ALLOWED_CONTRACTS),
        Regions: filterAllowed(b.regions, ALLOWED_REGIONS),
    };
}

// PUT /api/profile
router.put('/', requireAuth, async (req, res) => {
    await upsertProfile(req.user.Id, camposDoPerfil(req.body || {}));
    res.json({ profile: publicProfile(await getProfile(req.user.Id)) });
});

// POST /api/profile/reset  — volta o perfil aos padrões (mantém o CV)
// GET /api/profile/ampliar — tem pouca vaga? O que abrir no perfil, e quanto rende.
router.get('/ampliar', requireAuth, async (req, res) => {
    try { res.json(await sugestoesDePerfil(req.user)); } catch (e) {
        console.warn(`ampliar perfil: ${e.message}`);
        res.json({ pouca: false, sugestoes: [] });
    }
});

// POST /api/profile/ampliar { id } — aplica uma das sugestões (o servidor monta a mudança).
router.post('/ampliar', requireAuth, async (req, res) => {
    try { res.json(await aplicarSugestao(req.user, String(req.body?.id || ''))); } catch (e) {
        console.error(`ampliar perfil: ${e.message}`);
        res.status(500).json({ error: 'Não deu para mudar o perfil agora.' });
    }
});

// "Só vagas de até 90 dias" (ampliarPerfil.js): oferecido quando volta o email de um
// post antigo. `perfil` vazio = principal; o segundo só vale se for da pessoa.
const idDoPerfil = (v) => (/^\d{1,12}$/.test(String(v || '')) ? String(v) : null);
router.get('/recentes', requireAuth, async (req, res) => {
    try { res.json(await ofertaSoRecentes(req.user.Id, idDoPerfil(req.query.perfil))); } catch (e) {
        console.warn(`só recentes: ${e.message}`);
        res.json({ oferecer: false });
    }
});
router.post('/recentes', requireAuth, async (req, res) => {
    try { res.json(await ligarSoRecentes(req.user.Id, idDoPerfil(req.body?.perfil))); } catch (e) {
        console.error(`só recentes: ${e.message}`);
        res.status(500).json({ error: 'Não deu para mudar o perfil agora.' });
    }
});

// Quantas vagas sobram com este salário (contarPeloSalario), antes de a pessoa salvar.
router.get('/salario', requireAuth, async (req, res) => {
    const min = Math.round(Number(req.query.min)) || 0;
    try {
        res.json(await contarPeloSalario(req.user.Id, idDoPerfil(req.query.perfil), { SalaryMin: min > 0 ? min : null, StrictSalary: req.query.so === '1' }));
    } catch (e) {
        console.warn(`contagem por salário: ${e.message}`);
        res.json({ total: null });
    }
});

router.post('/reset', requireAuth, async (req, res) => {
    const current = await getProfile(req.user.Id);
    await upsertProfile(req.user.Id, { ...EMPTY_PROFILE });
    if (current?.CvPath) await setCv(req.user.Id, current.CvPath, current.CvName);
    res.json({ profile: publicProfile(await getProfile(req.user.Id)) });
});

// =========================
// DELETE /api/profile  { confirmacao: "APAGAR" }
// =========================
// Apagar o próprio perfil é direito do usuário e negar isso é pior que o risco.
// Mas um DELETE autenticado é IDÊNTICO vindo do dono cansado ou de alguém que
// entrou na conta — não há como distinguir os dois no momento do pedido.
//
// Por isso aqui não se destrói: arquiva-se. A linha vira um retrato em JSON em
// "ProfileBackups", que só o admin enxerga e restaura. Para o usuário o efeito é
// o que ele pediu (o perfil some, os envios param); para uma conta sequestrada,
// o estrago é reversível.
//
// O arquivo do currículo NÃO é removido do Storage de propósito: sem ele, a
// restauração devolveria um perfil sem o PDF — ou seja, não restauraria nada.
router.delete('/', requireAuth, async (req, res) => {
    // Confirmação explícita: um DELETE que dispara sozinho por um clique errado
    // (ou por um CSRF qualquer) não pode apagar o trabalho de configuração de
    // alguém. A palavra vem digitada do cliente.
    if (String(req.body?.confirmacao || '').trim().toUpperCase() !== 'APAGAR') {
        return res.status(400).json({ error: 'Confirmação inválida. Digite APAGAR para confirmar.' });
    }

    const atual = await getProfile(req.user.Id);
    if (!atual) return res.status(404).json({ error: 'Você ainda não tem um perfil para apagar.' });

    await sql.begin(async (tx) => {
        // O backup é gravado ANTES de apagar, na mesma transação: se o insert
        // falhar, o delete não acontece. Backup "quase sempre" não é backup.
        await tx`
            insert into "ProfileBackups" ("UserId", "Snapshot", "DeletedBy", "Ip", "UserAgent")
            values (${req.user.Id}, ${tx.json(atual)}, 'user',
                    ${(req.headers['x-forwarded-for'] || req.ip || '').toString().slice(0, 90)},
                    ${(req.headers['user-agent'] || '').toString().slice(0, 200)})`;
        await tx`delete from "Profiles" where "UserId" = ${req.user.Id}`;
        // Fila pendente morre junto: sem perfil e sem CV, cada envio agendado
        // falharia um a um e encheria o histórico de erro.
        await tx`delete from "SendQueue" where "UserId" = ${req.user.Id} and "Status" = 'queued'`;
    });

    invalidateMatches(req.user.Id);
    console.log(`🗑️  perfil apagado por ${req.user.Email} (backup guardado)`);
    res.json({ ok: true });
});

// POST /api/profile/cv  (multipart/form-data, campo "cv")
router.post('/cv', requireAuth, (req, res) => {
    uploadCvMem.single('cv')(req, res, async (err) => {
        if (err) return res.status(400).json({ error: err.message });
        if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
        try {
            const current = await getProfile(req.user.Id);
            if (!current) await upsertProfile(req.user.Id, { ...EMPTY_PROFILE });
            const key = await uploadCv(req.user.Id, req.file);
            await setCv(req.user.Id, key, req.file.originalname);
            // remove o CV anterior do Storage (best-effort; ignora caminhos legados de disco)
            if (current?.CvPath && current.CvPath !== key) await removeCv(current.CvPath);
            res.json({ profile: publicProfile(await getProfile(req.user.Id)), semTexto: !(await pdfTemTexto(req.file.buffer)) });
        } catch (e) {
            console.error('Erro no upload do CV:', e.message);
            res.status(500).json({ error: 'Erro ao salvar o currículo' });
        }
    });
});

// POST /api/profile/import-linkedin  (multipart "pdf") — extrai e devolve SUGESTÕES
router.post('/import-linkedin', requireAuth, (req, res) => {
    uploadMem.single('pdf')(req, res, async (err) => {
        if (err) return res.status(400).json({ error: err.message });
        if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
        try {
            const text = await pdfToText(req.file.buffer);
            if (!text || text.trim().length < 30) {
                return res.status(422).json({ error: 'Não consegui ler o texto do PDF. Use o PDF exportado pelo próprio LinkedIn.' });
            }
            res.json({ extracted: parseLinkedInText(text) });
        } catch (e) {
            console.error('Erro ao importar LinkedIn:', e.message);
            res.status(422).json({ error: 'Falha ao processar o PDF. Verifique se é um PDF válido do LinkedIn.' });
        }
    });
});

export default router;
export { publicProfile };
