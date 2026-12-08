import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validarParagrafo, lerResposta, inserirParagrafo, limparParagrafo, mensagemParaIa, PARAGRAFO_MAX } from '../services/emailIaLogic.js';
import { PLANS, planOf } from '../config/plans.js';

const CV = 'Desenvolvedor .NET com 5 anos de experiência. Migrei 12 APIs para .NET 8 na Acme. React 18, SQL Server.';
const BOM = 'Trabalho há 5 anos com .NET e migrei 12 APIs para .NET 8 na Acme, o que conversa direto com a modernização que a vaga descreve. Também uso SQL Server no dia a dia.';

test('parágrafo com números do currículo passa', () => {
    assert.equal(validarParagrafo(BOM, { curriculo: CV }), BOM);
});

test('número que não está no currículo é invenção: o parágrafo não vai', () => {
    const inventado = BOM.replace('12 APIs', '40 APIs');
    assert.equal(validarParagrafo(inventado, { curriculo: CV }), null);
    assert.equal(validarParagrafo(`${BOM} Reduzi 30% do tempo de deploy.`, { curriculo: CV }), null);
});

test('email, link e lembrete entre colchetes não vão', () => {
    assert.equal(validarParagrafo(`${BOM} Meu contato: eu@x.com`, { curriculo: CV }), null);
    assert.equal(validarParagrafo(`${BOM} Veja https://meusite.dev`, { curriculo: CV }), null);
    assert.equal(validarParagrafo(`${BOM} [quantos usuários?]`, { curriculo: CV }), null);
});

test('curto, longo ou JSON quebrado: vai o modelo de sempre', () => {
    assert.equal(validarParagrafo('Tenho experiência.', { curriculo: CV }), null);
    assert.equal(validarParagrafo('a '.repeat(PARAGRAFO_MAX), { curriculo: CV }), null);
    assert.equal(lerResposta('não é json', { curriculo: CV }), null);
    assert.equal(lerResposta(JSON.stringify({ paragrafo: BOM }), { curriculo: CV }), BOM);
});

test('travessão, markdown e chaves de variável saem', () => {
    assert.equal(limparParagrafo('Uso **React** — e {sender_name} *muito*'), 'Uso React, e sendername muito');
});

test('o parágrafo entra antes da despedida e o resto do modelo fica igual', () => {
    const modelo = 'Olá {recruiter_name},\n\nMe chamo {sender_name} e vi a vaga de {job_title}.\n\nAtenciosamente,\n{sender_name}\n\n{direct_contact}';
    const saida = inserirParagrafo(modelo, BOM).split('\n\n');
    assert.deepEqual(saida, ['Olá {recruiter_name},', 'Me chamo {sender_name} e vi a vaga de {job_title}.', BOM, 'Atenciosamente,\n{sender_name}', '{direct_contact}']);
    // Sem despedida reconhecível: antes do último parágrafo.
    assert.deepEqual(inserirParagrafo('A\n\nB\n\nC', BOM).split('\n\n'), ['A', 'B', BOM, 'C']);
    // Despedida em inglês.
    assert.deepEqual(inserirParagrafo('Hi,\n\nI saw the role.\n\nBest regards,\nAna', BOM).split('\n\n'), ['Hi,', 'I saw the role.', BOM, 'Best regards,\nAna']);
    assert.equal(inserirParagrafo('Só um parágrafo', BOM), `Só um parágrafo\n\n${BOM}`);
    assert.equal(inserirParagrafo(modelo, null), modelo);
});

test('a mensagem leva currículo e vaga, nunca o email do recrutador', () => {
    const m = mensagemParaIa({ curriculo: CV, job: { JobTitle: 'Dev .NET', Company: 'Acme', Email: 'rh@acme.com', Description: 'Vaga .NET' }, lang: 'en' });
    assert.match(m, /inglês/);
    assert.match(m, /Dev \.NET/);
    assert.ok(!m.includes('rh@acme.com'));
});

test('plano Automático + IA: R$ 100, 100 por dia, com email da IA; o Automático não tem', () => {
    assert.equal(PLANS.iaplus.price, 100);
    assert.equal(PLANS.iaplus.dailyLimit, 100);
    assert.equal(planOf('iaplus').emailIa, true);
    assert.ok(planOf('iaplus').autoSend, 'tem tudo do Automático (envio às 9h, dois perfis)');
    assert.ok(!planOf('starter').emailIa);
    assert.ok(!planOf('free').emailIa);
});

test('o checkout aceita o plano novo e o envio passa pela IA só sem email editado', () => {
    const billing = readFileSync(new URL('../routes/billing.js', import.meta.url), 'utf8');
    assert.match(billing, /z\.enum\(\['starter', 'iaplus'\]\)/);
    const sender = readFileSync(new URL('../services/sender.js', import.meta.url), 'utf8');
    assert.match(sender, /editado \? \{ subject: editado\.subject, body: editado\.body \}\s*: await modeloComIa/);
});
