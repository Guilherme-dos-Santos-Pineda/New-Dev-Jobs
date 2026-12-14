import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { perfilEfetivo, dadosProprios, dividirCota, juntarLotes, cotaValida, limparNome, maxPerfis, CAMPOS_PROPRIOS } from '../services/perfisLogic.js';
import { buildSendPlan } from '../services/sendQueue.js';
import { PLANS } from '../config/plans.js';

const principal = {
    UserId: 'u1', Areas: ['backend'], Levels: ['pleno'], Region: 'br', CvPath: 'cv-pt.pdf', CvName: 'cv.pdf',
    Phone: '11 9', Linkedin: 'in/eu', BlockedWords: ['Minha Empresa'], BlockedDomains: ['minhaempresa.com'],
};

test('segundo perfil: filtros e currículo dele, contato e bloqueios do principal', () => {
    const extra = { Id: 7, Nome: 'Gestão · Exterior', Dados: { Areas: ['po'], Levels: ['manager'], Region: 'intl', CvPath: 'cv-en.pdf', CvName: 'cv-en.pdf' } };
    const p = perfilEfetivo(principal, extra);
    assert.deepEqual(p.Areas, ['po']);
    assert.equal(p.Region, 'intl');
    assert.equal(p.CvPath, 'cv-en.pdf');
    assert.equal(p.PerfilId, '7');
    // A empresa onde a pessoa trabalha não recebe currículo por nenhum dos perfis.
    assert.deepEqual(p.BlockedWords, ['Minha Empresa']);
    assert.deepEqual(p.BlockedDomains, ['minhaempresa.com']);
    assert.equal(p.Phone, '11 9');
});

test('segundo perfil vazio NÃO herda os filtros nem o currículo do principal', () => {
    const p = perfilEfetivo(principal, { Id: 8, Nome: 'Novo', Dados: {} });
    assert.deepEqual(p.Areas, []);
    assert.equal(p.CvPath, null, 'sem currículo próprio não envia com o do principal');
    assert.equal(p.Region, 'br');
});

test('principal sem extra fica igual, com PerfilId nulo', () => {
    const p = perfilEfetivo(principal, null);
    assert.equal(p.PerfilId, null);
    assert.deepEqual(p.Areas, ['backend']);
    assert.equal(perfilEfetivo(undefined, null), undefined, 'sem perfil continua sem perfil');
});

test('dadosProprios guarda só os campos do perfil, nunca contato nem bloqueio', () => {
    const d = dadosProprios({ ...principal, Skills: ['C#'] });
    assert.equal(d.Phone, undefined);
    assert.equal(d.BlockedWords, undefined);
    assert.deepEqual(d.Skills, ['C#']);
    assert.ok(!CAMPOS_PROPRIOS.includes('BlockedWords') && !CAMPOS_PROPRIOS.includes('BlockedDomains'));
});

test('dividirCota: cada um a sua parte, e a sobra de um vai para o outro', () => {
    assert.deepEqual(dividirCota(20, 10, 100, 100), { principal: 10, extra: 10 });
    // Segundo perfil com só 3 vagas: o principal usa o resto do dia.
    assert.deepEqual(dividirCota(20, 10, 100, 3), { principal: 17, extra: 3 });
    // Principal com só 2 vagas: o segundo usa o resto.
    assert.deepEqual(dividirCota(20, 10, 2, 100), { principal: 2, extra: 18 });
    // Dia já usado em parte: divide o que resta.
    assert.deepEqual(dividirCota(6, 10, 100, 100), { principal: 0, extra: 6 });
    assert.deepEqual(dividirCota(0, 10, 100, 100), { principal: 0, extra: 0 });
});

test('juntarLotes: a mesma vaga não sai pelos dois perfis', () => {
    const lote = juntarLotes([1, 2, 3], [3, 4], 9);
    assert.deepEqual(lote, [{ id: '1', perfilId: null }, { id: '2', perfilId: null }, { id: '3', perfilId: null }, { id: '4', perfilId: '9' }]);
});

test('a fila grava de qual perfil é cada envio', () => {
    const plano = buildSendPlan('u', [10, { id: 20, perfilId: '9' }], 0, () => 60);
    assert.deepEqual(plano.map((p) => [p.JobId, p.PerfilId]), [[10, null], [20, 9]]);
});

test('cota, nome e quem pode ter dois perfis', () => {
    assert.equal(cotaValida(10, 20), 10);
    assert.equal(cotaValida(50, 20), 19, 'o principal fica com pelo menos 1');
    assert.equal(cotaValida(0, 20), 1);
    assert.equal(cotaValida('x', 20), 10);
    assert.equal(limparNome('  Gestão <b>\n Exterior '), 'Gestão b Exterior');
    assert.equal(maxPerfis(PLANS.free), 1);
    assert.equal(maxPerfis(PLANS.starter), 1, 'dois perfis só no Automático + IA');
    assert.equal(maxPerfis(PLANS.iaplus), 2);
});

test('o envio usa o currículo do segundo perfil, sem a versão da IA do principal', async () => {
    const sender = await readFile(new URL('../services/sender.js', import.meta.url), 'utf8');
    assert.match(sender, /perfilId \? null : await versaoParaEnvio\(user, job\)/);
    assert.match(sender, /"PerfilId", "EmailIa"\)/);
    const worker = await readFile(new URL('../worker.js', import.meta.url), 'utf8');
    assert.match(worker, /select "Status", "PerfilId" from "SendQueue"/);
});

test('cota 0 tira o segundo perfil do envio automático, nem com a sobra do principal', () => {
    assert.deepEqual(dividirCota(100, 0, 10, 80), { principal: 10, extra: 0 });
    assert.deepEqual(dividirCota(100, 0, 200, 80), { principal: 100, extra: 0 });
    // Cota 1 continua recebendo a sobra (regra de sempre).
    assert.deepEqual(dividirCota(100, 1, 10, 80), { principal: 10, extra: 80 });
});
