// Títulos das seções do currículo no idioma DO CURRÍCULO, não do app: a versão em
// inglês mostrava "Resumo profissional" na tela (relato de 12/12/2026). São os mesmos
// rótulos do PDF do envio (backend/services/cvPdf.js, ROTULOS): mudou lá, mude aqui.
const ROTULOS = {
    pt: { resumo: 'Resumo profissional', habilidades: 'Habilidades', experiencia: 'Experiência', projetos: 'Projetos', formacao: 'Formação', certificacoes: 'Certificações', idiomas: 'Idiomas', tecnologias: 'Tecnologias', stack: 'Stack' },
    en: { resumo: 'Professional summary', habilidades: 'Skills', experiencia: 'Experience', projetos: 'Projects', formacao: 'Education', certificacoes: 'Certifications', idiomas: 'Languages', tecnologias: 'Technologies', stack: 'Stack' },
};

export function rotulosCv(lang) {
    return ROTULOS[lang === 'en' ? 'en' : 'pt'];
}
