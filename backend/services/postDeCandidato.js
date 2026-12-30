// =========================
// Post de quem PROCURA emprego não é vaga
// =========================
// Relato de pagante (29/12/2026): o currículo foi para um rapaz com "aberto a
// oportunidades júnior", "remoto" e o email dele no post. A IA disse que era vaga,
// com 85 de confiança, e nada conferia depois. Medido no mesmo dia em 15 mil vagas:
// 16 posts assim, 56 currículos enviados.
//
// Só conta a pessoa falando de SI ("estou em busca de uma oportunidade"). Palavra
// solta apaga vaga boa: "marque quem está em busca de recolocação" e #opentowork
// aparecem em centenas de anúncios de verdade. Na dúvida, continua sendo vaga.

const limpo = (s) => String(s || '').normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[’`´]/g, "'").replace(/\s+/g, ' ');

// Até 4 palavras entre o verbo e o alvo, e nenhuma pode ser gente: "estou em busca de
// profissionais para uma oportunidade" é recrutador.
const GENTE = '(?:profission|pesso|talent|candidat|alguem|quem|desenvolved|programador|analista|consultor|engenheir|especialista|estagiari|tecnic|gerente|coordenador|profesional|desarrollador)';
const MEIO = `(?:(?!${GENTE})[^\\s.!?]+ ){0,4}?`;
const ALVO = '(?:recoloca\\w*|oportunidades?|estagio|emprego|trabalho|vagas?|colocacao)\\b';

const GENTE_EN = '(?:experienc|develop|engineer|manager|candidat|consult|profession|talent|people|someone|architect|analyst|specialist|designer|tester|skilled|qualified|strong|senior|junior|lead)';
const MEIO_EN = `(?:(?!${GENTE_EN})[^\\s.!?]+ ){0,6}?`;

const PROCURA_PARA_SI = [
    new RegExp(`(?<!nao )\\b(?:estou|sigo|continuo|ando|me encontro)(?: \\w+){0,2} (?:em busca|a procura|buscando|procurando)(?: ativamente)? (?:de |por |da |pela )?${MEIO}${ALVO}`),
    // "Busco uma oportunidade como...", no começo da frase. "Se você busca" não entra.
    new RegExp(`(?:^|[.!?;\\n] ?|\\beu )(?:busco|procuro)(?: ativamente)? (?:por )?(?:(?:uma?|novas?|minha|primeira) ){0,3}(?:recoloca\\w*|oportunidades?|estagio|emprego)\\b`),
    new RegExp(`(?<!nao )\\bestou (?:(?!nao)\\w+ )?(?:abert[oa]|disponivel) (?:a|para|ao)\\b[^\\w]{0,6}(?:novas? |receber )?(?:oportunidades|propostas|vagas)`),
    /\bestou (?:ha \w+ meses )?(?:desempregad[oa]|sem trabalho|sem emprego)\b/,
    /\bestou ha (?:\w+ )?(?:meses|semanas|anos) (?:desempregad[oa]|sem (?:trabalho|emprego))\b/,
    /\bse (?:a )?(?:tua|sua|vossa) empresa (?:precisa|procura|busca) (?:de )?(?:um|uma) .{0,60}(?:vamos conversar|me chama|entre em contato|estou)/,
    new RegExp(`\\bi(?: a|')m (?:[\\w-]+ ){0,3}(?:exploring|looking for|seeking|searching for|open to|available for) ${MEIO_EN}(?:opportunit\\w+|roles?|positions?|jobs?|internships?)\\b`),
    /\b(?:me encuentro|estoy) (?:\w+ ){0,3}(?:busqueda|buscando|busca)(?: activa)? (?:de )?(?:(?:nuevas?|una?|mi|primera?) ){0,3}(?:oportunidad(?:es)?|empleo|trabajo)\b/,
];

// Quem contrata também fala em primeira pessoa. Com um destes no texto, segue sendo vaga.
const CONTRATA = /\b(?:estamos|estou|empresa esta|cliente esta) (?:contratando|selecionando|recrutando)|\bvagas? abertas?\b|\bwe(?: a|')re (?:hiring|looking)|\b(?:envi[ea]r?|envien?|mand[ea]r?|encaminh[ea]r?)(?: \w+)? (?:o |a )?(?:seu |teu |sua |tu )?(?:curriculo|cv)\b|\bsend (?:me |us )?your (?:cv|resume)|\bshare your (?:cv|resume)|\brequisitos ?:/;

/** O texto é de alguém procurando emprego para si, e não de quem contrata? */
export function postDeCandidato(texto) {
    const t = limpo(texto);
    if (!PROCURA_PARA_SI.some((re) => re.test(t))) return false;
    return !CONTRATA.test(t);
}
