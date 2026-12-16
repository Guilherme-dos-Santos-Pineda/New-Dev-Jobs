import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarLote, vagasDoRodizio } from '../services/filaMonitoramentoLogic.js';

const P = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10'];
const R = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r10'];

test('lote de 10: 7 produtivos e 3 do rodízio', () => {
    const lote = montarLote(P, R, 10);
    assert.equal(lote.length, 10);
    assert.deepEqual(lote.filter((u) => u.startsWith('p')), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
    assert.deepEqual(lote.filter((u) => u.startsWith('r')), ['r1', 'r2', 'r3']);
});

test('regressão: quem nunca é produtivo entra mesmo com a fila produtiva cheia', () => {
    // Até 16/12/2026 o lote era só produtivo e 1.060 recrutadores nunca eram visitados.
    const lote = montarLote(P, ['parado-ha-meses'], 10);
    assert.ok(lote.includes('parado-ha-meses'));
});

test('não repete quem aparece nas duas filas', () => {
    const lote = montarLote(['a', 'b', 'c'], ['b', 'c', 'd'], 10);
    assert.deepEqual(lote, ['a', 'b', 'c', 'd']);
});

test('fila produtiva curta: o rodízio completa o lote', () => {
    assert.deepEqual(montarLote(['p1'], R, 5), ['p1', 'r1', 'r2', 'r3', 'r4']);
});

test('rodízio vazio: os produtivos completam o lote', () => {
    assert.deepEqual(montarLote(P, [], 10), P);
});

test('lote de 1 fica só com o produtivo; sem limite devolve tudo', () => {
    assert.equal(vagasDoRodizio(1), 0);
    assert.deepEqual(montarLote(P, R, 1), ['p1']);
    assert.equal(montarLote(P, R, null).length, 20);
});
