import test from 'node:test';
import assert from 'node:assert/strict';
import { vagaDeLideranca } from '../services/classify.js';
import { passesFilters, candidatasDoPerfil } from '../services/jobsQuery.js';
import { computeMatch } from '../services/matching.js';

// Área "Liderança" (14/12/2026, pedido do dono): gerência, diretoria, C-level,
// supervisão e coordenação de qualquer área, lida pelo título.
const vaga = (JobTitle, extra = {}) => ({ Id: JobTitle, JobTitle, Email: 'rh@empresa.com.br', Description: 'Envie seu currículo.', IsBR: true, CreatedAt: new Date(), ...extra });

test('reconhece liderança pelo título, de TI ou não', () => {
    for (const t of ['Gerente de TI', 'Gerente Comercial', 'Diretor(a) Financeiro', 'CTO', 'Head de Engenharia', 'Head of Data',
        'Supervisor(a) de Vendas', 'Coordenadora de RH', 'VP de Tecnologia', 'Chief Technology Officer', 'Engineering Manager', 'Líder de Equipe']) {
        assert.equal(vagaDeLideranca({ JobTitle: t }), true, t);
    }
});

test('o que tem nome de chefe e não lidera gente fica de fora', () => {
    for (const t of ['Product Manager', 'Gerente de Projetos', 'Gerente de Contas', 'Account Manager', 'Tech Lead Java', 'Líder Técnico',
        'Diretor de Arte', 'Headhunter', 'Head Hunter Tech', 'Arquiteto Adobe Experience Manager', 'Sócio de consultoria',
        'Vendedor - Presidente Prudente/SP', 'Desenvolvedor Pleno']) {
        assert.equal(vagaDeLideranca({ JobTitle: t }), false, t);
    }
});

test('outra profissão, vaga encerrada e "Não é TI" seguem fora', () => {
    assert.equal(vagaDeLideranca({ JobTitle: 'Supervisor de Limpeza' }), false);
    assert.equal(vagaDeLideranca({ JobTitle: 'Coordenador Pedagógico' }), false);
    assert.equal(vagaDeLideranca({ JobTitle: 'Gerente de Enfermagem' }), false);
    assert.equal(vagaDeLideranca({ JobTitle: 'Gerente Comercial', Description: 'Processo seletivo encerrado.' }), false);
    assert.equal(vagaDeLideranca({ JobTitle: 'Gerente Comercial', AiClassification: 'removida-admin' }), false);
});

test('quem marca Liderança recebe liderança de TI e de fora, e só ela', () => {
    const p = { Areas: ['lideranca'], Region: 'br' };
    assert.equal(passesFilters(vaga('Gerente Comercial'), p), true);
    assert.equal(passesFilters(vaga('Gerente de TI'), p), true);
    assert.equal(passesFilters(vaga('CTO'), p), true);
    assert.equal(passesFilters(vaga('Desenvolvedor Back-end Pleno'), p), false);
    assert.equal(passesFilters(vaga('Assistente Administrativo'), p), false);
});

test('é opt-in: sem marcar, nada muda', () => {
    assert.equal(passesFilters(vaga('Gerente Comercial'), { Areas: ['backend'], Region: 'br' }), false);
    assert.equal(passesFilters(vaga('Gerente Comercial'), null), false);
    // Liderança junto de outra área soma as duas.
    const p = { Areas: ['lideranca', 'backend'], Region: 'br' };
    assert.equal(passesFilters(vaga('Desenvolvedor Back-end Pleno'), p), true);
    assert.equal(passesFilters(vaga('Gerente Comercial'), p), true);
});

test('o corte barato não é mais restritivo que passesFilters', () => {
    const p = { Areas: ['lideranca'], Region: 'br' };
    const vagas = [
        vaga('Gerente Comercial', { Area: 'nontech' }), vaga('Gerente de TI', { Area: 'suporte' }),
        vaga('Head de Dados', { Area: 'data' }), vaga('Desenvolvedor Pleno', { Area: 'dev' }),
    ];
    const pelaRegra = vagas.filter((j) => passesFilters(j, p)).map((j) => j.Id);
    assert.deepEqual(candidatasDoPerfil(vagas, p).map((j) => j.Id), pelaRegra);
    assert.equal(pelaRegra.length, 3);
});

test('no match, vaga de liderança não leva a penalidade de área nem depende das skills', () => {
    const p = { Areas: ['lideranca'], Skills: ['React'] };
    const m = computeMatch(p, vaga('Gerente Comercial', { Skills: [] }));
    assert.equal(m.areaMismatch, false);
    assert.ok(m.score >= 50, `score ${m.score}`);
});
