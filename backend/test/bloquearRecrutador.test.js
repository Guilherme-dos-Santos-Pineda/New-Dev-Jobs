import { test } from 'node:test';
import assert from 'node:assert/strict';
import { opcoesDeBloqueio, aplicarBloqueio } from '../services/bloquearRecrutadorLogic.js';
import { normalizeBloqueio, normalizeList } from '../services/normalize.js';
import { bloqueadaPeloUsuario } from '../services/jobsQuery.js';

test('opções: domínio só quando é de empresa', () => {
    assert.deepEqual(opcoesDeBloqueio('rh@acme.com.br'), { emails: ['rh@acme.com.br'], dominio: 'acme.com.br' });
    assert.deepEqual(opcoesDeBloqueio('vendas.cv@gmail.com'), { emails: ['vendas.cv@gmail.com'], dominio: null });
    assert.deepEqual(opcoesDeBloqueio(null), { emails: [], dominio: null });
});

test('bloquear o email acrescenta todos os endereços da vaga, sem duplicar', () => {
    const r = aplicarBloqueio({ words: ['Itaú', 'rh@acme.com'], domains: [] }, 'RH@acme.com, jobs@acme.com', 'email');
    assert.deepEqual(r.words, ['Itaú', 'rh@acme.com', 'jobs@acme.com']);
    assert.deepEqual(r.adicionados, ['jobs@acme.com']);
});

test('bloquear a empresa vai para os domínios; email pessoal recusa', () => {
    const r = aplicarBloqueio({ words: [], domains: ['x.com'] }, 'rh@acme.com', 'empresa');
    assert.deepEqual(r.domains, ['x.com', 'acme.com']);
    assert.ok(aplicarBloqueio({}, 'fulano@gmail.com', 'empresa').erro);
    assert.ok(aplicarBloqueio({}, '', 'email').erro);
    assert.ok(aplicarBloqueio({}, 'rh@acme.com', 'tudo').erro);
});

test('email na lista de bloqueio sobrevive ao salvar o perfil (antes virava "rh acme.com")', () => {
    assert.deepEqual(normalizeList(['RH@Acme.com.br', 'javascript', 'rh@acme.com.br'], normalizeBloqueio), ['rh@acme.com.br', 'JavaScript']);
});

test('o bloqueio salvo pelo botão de fato barra a vaga no feed e no envio', () => {
    const vaga = { JobTitle: 'Analista', Company: 'Consultoria X', Email: 'curriculo@vendecv.com.br', Description: '' };
    const porEmail = aplicarBloqueio({}, vaga.Email, 'email');
    assert.equal(bloqueadaPeloUsuario(vaga, { BlockedWords: porEmail.words }), true);
    const porEmpresa = aplicarBloqueio({}, vaga.Email, 'empresa');
    assert.equal(bloqueadaPeloUsuario({ ...vaga, Email: 'outro@vendecv.com.br' }, { BlockedDomains: porEmpresa.domains }), true);
    assert.equal(bloqueadaPeloUsuario({ ...vaga, Email: 'rh@outra.com' }, { BlockedWords: porEmail.words }), false);
});
