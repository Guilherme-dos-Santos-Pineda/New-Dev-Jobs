import { SISTEMA_VERSAO, mensagemVersao } from './cvVersoesLogic.js';
import { iaNestaVaga } from './emailIaLogic.js';

// =========================
// Currículo sob medida para UMA vaga (plano "Automático + IA", 08/12/2026): regra pura
// =========================
// Mesmo prompt e mesmas travas das versões por tipo de vaga (cvVersoesLogic.js): não
// inventa empresa, data, número nem tecnologia, e `lerVersao` passa pelo
// `conferirFatos` (ano e cidade que não estão no original saem). A diferença é o
// alvo: o anúncio desta vaga, não exemplos de um tipo.

export const NOME_SOB_MEDIDA = 'Sob medida para a vaga (IA)';

export const SISTEMA_VAGA = SISTEMA_VERSAO
    .replace('para um TIPO de vaga, a partir de exemplos reais dessas vagas.', 'para UMA vaga específica, a partir do anúncio dela. O objetivo é o currículo ficar o mais compatível possível com ESTA vaga, sem mentir.')
    .replace('que mais importam para essas vagas', 'que mais importam para esta vaga')
    .replace('o que não ajuda nesse tipo de vaga', 'o que não ajuda nesta vaga')
    .replace('voltado para esse tipo de vaga', 'voltado para esta vaga')
    .replace('Use as palavras das vagas SÓ', 'Use as palavras do anúncio SÓ');

export function mensagemParaVaga(textoCv, job = {}, { area = 'other', lang = 'pt' } = {}, agora = new Date()) {
    const skills = Array.isArray(job.Skills) ? job.Skills : String(job.Skills || '').split(',').map((s) => s.trim()).filter(Boolean);
    return mensagemVersao(textoCv, {
        area, lang,
        exemplos: [{ titulo: job.JobTitle || 'Vaga', empresa: job.Company || '', skills, descricao: String(job.Description || '').slice(0, 4000) }],
    }, agora);
}

/** Esta vaga ganha o currículo sob medida? Mesma regra das 10 do email: N por dia, vaga compatível. */
export function cvNestaVaga({ limite, usadasHoje = 0, matchScore = 0 }) {
    return iaNestaVaga({ limite, usadasHoje, matchScore });
}
