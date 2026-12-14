import { vagaDeLideranca, areaDaVaga } from './classify.js';
import { AREA_LIDERANCA, AREA_LIDERANCA_TI } from '../config/areas.js';

// O classificador de área não conhece o topo da liderança de TI: "CTO", "Diretor de
// Tecnologia", "Head de Dados" e "Head de Produto" saem como nontech (medido no dia).
// Então liderança de TI é a vaga de área técnica OU com tecnologia escrita no título.
// "Digital" sozinho fica de fora ("Gerente de Marketing Digital"), e "segurança" só a da informação.
const TI_NO_TITULO = /\b(?:ti|t\.i|it|tecnologia|technology|tech|software|sistemas?|systems?|dados|data|bi|analytics|engenharia de (?:software|dados)|engineering|infraestrutura|infrastructure|seguranca da informacao|ciberseguranca|cybersecurity|information security|cloud|devops|sre|qa|testes|sap|erp|crm|transformacao digital|produto|product|cto|cio|ciso|cdo|ia|ai|inteligencia artificial|machine learning|noc|soc|service desk|arquitetura)\b/;
const semAcento = (t) => String(t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const lista = (v) => (Array.isArray(v) ? v : (() => { try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; } })());

/**
 * A área de liderança que esta vaga atende para quem escolheu `areas`, ou null.
 * 'lideranca' aceita liderança de qualquer área; 'lideranca_ti' só a de tecnologia,
 * isto é, a de área técnica ou com tecnologia no título (14/12/2026, pedido do dono:
 * "Gerente de Controladoria" não serve para quem procura liderança de TI).
 * Usada pelo filtro, pelo corte barato e pelo match: os três têm de concordar.
 */
export function liderancaDaVaga(job, areas) {
    const escolhidas = lista(areas);
    const qualquer = escolhidas.includes(AREA_LIDERANCA);
    const deTI = escolhidas.includes(AREA_LIDERANCA_TI);
    if ((!qualquer && !deTI) || !vagaDeLideranca(job)) return null;
    if (qualquer) return AREA_LIDERANCA;
    return areaDaVaga(job) !== 'nontech' || TI_NO_TITULO.test(semAcento(job.JobTitle)) ? AREA_LIDERANCA_TI : null;
}

/** O perfil só quer liderança? Aí título vago ("Vaga") não passa: não é vaga de liderança. */
export function soLideranca(areas) {
    const escolhidas = lista(areas);
    return escolhidas.length > 0 && escolhidas.every((a) => a === AREA_LIDERANCA || a === AREA_LIDERANCA_TI);
}
