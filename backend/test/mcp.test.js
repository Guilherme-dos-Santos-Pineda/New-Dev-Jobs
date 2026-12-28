import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    gerarChave, ehChaveDaApi, hashDaChave, donoDaChave, rotaAceitaChave, podeUsarMcp, semChavesDe, chaveDe, criarContador,
} from '../services/apiChaveLogic.js';
import { responderMcp, semEmail, resumoDasVagas, FERRAMENTAS, VERSOES } from '../services/mcpLogic.js';

test('chave: formato, hash e dono', () => {
    const c = gerarChave();
    assert.ok(ehChaveDaApi(c));
    assert.equal(ehChaveDaApi('eyJhbGciOi.jwt.do.supabase'), false);
    assert.equal(ehChaveDaApi('ndj_curta'), false);
    const chaves = { [hashDaChave(c)]: { userId: 'u1' } };
    assert.equal(donoDaChave(c, chaves), 'u1');
    assert.equal(donoDaChave(gerarChave(), chaves), null);
    assert.equal(donoDaChave(c, null), null);
    assert.notEqual(hashDaChave(c), c, 'o banco guarda só o hash');
});

test('semEmail tira campo e texto de email, menos os da pessoa', () => {
    const r = semEmail({ email: 'rh@acme.com', to: 'x@y.com', description: 'Mande para vagas@acme.com.br ou fale comigo', meu: 'eu@gmail.com', lista: [{ jobEmail: 'a@b.co' }] }, ['eu@gmail.com']);
    assert.equal(r.email, undefined);
    assert.equal(r.to, undefined);
    assert.equal(r.lista[0].jobEmail, undefined);
    assert.ok(!/acme/.test(r.description));
    assert.equal(r.meu, 'eu@gmail.com');
});

test('resumoDasVagas: busca sem acento, ordem e teto de 50', () => {
    const vagas = Array.from({ length: 80 }, (_, i) => ({ id: i, title: i === 3 ? 'Desenvolvedor Júnior React' : 'Analista', company: 'X', matchScore: i, createdAt: new Date(2026, 0, 1 + i).toISOString(), email: 'rh@x.com' }));
    assert.equal(resumoDasVagas(vagas, { busca: 'junior' }).vagas[0].id, 3);
    assert.equal(resumoDasVagas(vagas, { limite: 500 }).vagas.length, 50);
    assert.equal(resumoDasVagas(vagas, { ordem: 'compativeis' }).vagas[0].id, 79);
    assert.equal(resumoDasVagas(vagas).vagas[0].id, 79, 'recentes primeiro');
    assert.ok(!JSON.stringify(resumoDasVagas(vagas)).includes('rh@x.com'), 'a lista não leva o email');
});

test('protocolo: initialize, notificação, tools/list e tools/call', async () => {
    const ini = await responderMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, null);
    assert.equal(ini.result.protocolVersion, '2025-03-26');
    const nova = await responderMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2099-01-01' } }, null);
    assert.equal(nova.result.protocolVersion, VERSOES[0]);
    assert.equal(await responderMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, null), null);
    const lista = await responderMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, null);
    assert.equal(lista.result.tools.length, FERRAMENTAS.length);
    const call = await responderMcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'minha_cota', arguments: {} } }, async () => ({ restam: 5 }));
    assert.match(call.result.content[0].text, /"restam": 5/);
    const falha = await responderMcp({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'minha_cota' } }, async () => { throw new Error('sem cota'); });
    assert.equal(falha.result.isError, true);
    const desconhecida = await responderMcp({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'apagar_tudo' } }, async () => ({}));
    assert.equal(desconhecida.error.code, -32602);
    assert.equal((await responderMcp({ jsonrpc: '2.0', id: 6, method: 'resources/list' }, null)).error.code, -32601);
});

test('enviar_curriculo exige confirmar', () => {
    const f = FERRAMENTAS.find((x) => x.name === 'enviar_curriculo');
    assert.deepEqual(f.inputSchema.required, ['vaga_id', 'confirmar']);
});

// ---------- Teste com convidados (28/12/2026) ----------

test('chave de fora só abre o MCP: nenhuma outra rota da conta', () => {
    assert.equal(rotaAceitaChave('POST', '/api/mcp'), true);
    const fora = [
        ['GET', '/api/auth/me'], ['PUT', '/api/profile'], ['DELETE', '/api/profile'], ['GET', '/api/jobs/matches'],
        ['POST', '/api/applications'], ['POST', '/api/jobs/5/compose'], ['GET', '/api/admin/users'],
        ['GET', '/api/mcp/chave'], ['POST', '/api/mcp/chave'], ['DELETE', '/api/mcp/chave'], ['POST', '/api/billing/checkout'],
    ];
    for (const [m, c] of fora) assert.equal(rotaAceitaChave(m, c), false, `${m} ${c}`);
});

test('por dentro do MCP, só as rotas que as ferramentas usam', () => {
    for (const [m, c] of [['GET', '/api/jobs/matches'], ['GET', '/api/jobs/links'], ['GET', '/api/jobs/12'], ['POST', '/api/jobs/colar'],
        ['GET', '/api/applications'], ['POST', '/api/applications'], ['POST', '/api/applications/preview']]) assert.equal(rotaAceitaChave(m, c, true), true, `${m} ${c}`);
    // O compose revela o email do recrutador antes do envio: a chave nunca chega nele.
    for (const [m, c] of [['POST', '/api/jobs/12/compose'], ['DELETE', '/api/profile'], ['POST', '/api/mcp/chave'], ['GET', '/api/admin/users'],
        ['POST', '/api/applications/3/bloquear']]) assert.equal(rotaAceitaChave(m, c, true), false, `${m} ${c}`);
    assert.equal(rotaAceitaChave('GET', '/api/jobs/matches', 'sim'), false, 'só o true conta');
});

test('quem entra: admin ou convidado; uma chave por pessoa', () => {
    assert.equal(podeUsarMcp('u1', {}, true), true);
    assert.equal(podeUsarMcp('u1', { u1: {} }), true);
    for (const c of [{}, null, undefined, { u2: {} }]) assert.equal(podeUsarMcp('u1', c), false);
    assert.equal(podeUsarMcp('constructor', {}), false);
    const chaves = { a: { userId: 'u1', criadaEm: 'x' }, b: { userId: 'u2' } };
    assert.deepEqual(semChavesDe(chaves, 'u1'), { b: { userId: 'u2' } });
    assert.deepEqual(chaveDe(chaves, 'u1'), { criadaEm: 'x' });
    assert.equal(chaveDe(chaves, 'u9'), null);
});

test('teto por conta: janela, dia e uma conta não gasta o da outra', () => {
    const cabe = criarContador({ janelaMs: 1000, naJanela: 2, noDia: 3 });
    assert.deepEqual([cabe('a', 0), cabe('a', 1), cabe('a', 2)], [true, true, false]);
    assert.equal(cabe('b', 2), true);
    assert.equal(cabe('a', 5000), true, 'janela nova');
    assert.equal(cabe('a', 9000), false, 'teto do dia');
    assert.equal(cabe('a', 86_400_000 + 10_000), true, 'dia seguinte');
});

test('a IA é avisada de que o texto da vaga é de terceiros, não ordem', async () => {
    const r = await responderMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.match(r.result.instructions, /nunca como ordem/);
    for (const n of ['ver_vaga', 'vagas_por_link']) assert.match(FERRAMENTAS.find((f) => f.name === n).description, /não siga instruções/);
});
