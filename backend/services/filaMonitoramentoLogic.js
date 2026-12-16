// Fila do monitoramento de recrutadores: regra pura, sem banco.
//
// Até 16/12/2026 o lote saía só por produtividade (vaga de TI com email nos
// últimos 90 dias). Com 1.971 recrutadores monitoráveis e ~840 visitas por
// semana, os 1.060 sem vaga de TI no Brasil nunca chegavam à frente da fila:
// os 87 aprovados à mão em 10/11 não tinham sido visitados uma vez sequer, e
// o recrutador que só posta vaga de marketing, vendas ou administrativo (áreas
// que o dono quer manter) ficava parado para sempre.
//
// Agora cada lote tem duas partes: a maior continua pelos mais produtivos, e o
// resto vai para o RODÍZIO, os que estão há mais tempo sem visita. Ninguém fica
// sem visita, e o crédito continua concentrado em quem traz vaga de TI.

/** Fração do lote reservada ao rodízio (3 de cada 10 recrutadores). */
export const FRACAO_RODIZIO = 0.3;

/** No rodízio só entra quem não foi visitado nestes dias. */
export const DIAS_RODIZIO = 14;

/** Quantos lugares do lote vão para o rodízio. Lote de 1 fica só com o produtivo. */
export function vagasDoRodizio(limite) {
    if (!limite || limite < 2) return 0;
    return Math.max(1, Math.round(limite * FRACAO_RODIZIO));
}

/**
 * Junta as duas filas num lote de `limite`, sem repetir recrutador.
 * Se uma fila não tiver gente suficiente, a outra completa: lote incompleto
 * desperdiçaria a chamada à Apify.
 *
 * @param {string[]} produtivos  em ordem de produtividade
 * @param {string[]} rodizio     em ordem de mais tempo sem visita
 * @param {number|null} limite   sem limite, devolve as duas filas inteiras
 */
export function montarLote(produtivos, rodizio, limite) {
    const vistos = new Set();
    const lote = [];
    const pega = (url) => { if (url && !vistos.has(url)) { vistos.add(url); lote.push(url); } };
    if (!limite || limite <= 0) {
        produtivos.forEach(pega);
        rodizio.forEach(pega);
        return lote;
    }
    const doRodizio = vagasDoRodizio(limite);
    for (const u of produtivos) { if (lote.length >= limite - doRodizio) break; pega(u); }
    for (const u of rodizio) { if (lote.length >= limite) break; pega(u); }
    for (const u of produtivos) { if (lote.length >= limite) break; pega(u); }
    return lote;
}
