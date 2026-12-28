import { test } from 'node:test';
import assert from 'node:assert/strict';
import { salarioDaVaga, foraDoSalario, lerNumero } from '../services/salarioLogic.js';
import { passesFilters, candidatasDoPerfil } from '../services/jobsQuery.js';
import { variantesDoPerfil } from '../services/ampliarPerfilLogic.js';
import { perfilEfetivo, dadosProprios } from '../services/perfisLogic.js';
import { camposDoPerfil } from '../routes/profile.js';

const max = (Salary, extra = {}) => salarioDaVaga({ Salary, IsBR: true, ...extra })?.maxMes;
const doPost = (Description, extra = {}) => salarioDaVaga({ Description, IsBR: true, ...extra });

test('lê número em formato brasileiro e americano', () => {
    for (const [t, n] of [['3.500,00', 3500], ['3,500.00', 3500], ['3500', 3500], ['12.000', 12000], ['7,5', 7.5], ['1.234.567', 1234567]]) assert.equal(lerNumero(t), n);
});

test('valor mensal, faixa e o maior dos regimes (textos reais)', () => {
    const casos = [['R$ 3.500,00 mensais', 3500], ['R$1.663,00 até R$2.613,00', 2613], ['R$ 2.400,00 a 2.600,00', 2600], ['15-18k', 18000], ['R$7-8k', 8000],
        ['R$ 10 mil a R$ 12mil + variável', 12000], ['1.621,00', 1621], ['CLT: R$ 8.800,00 / PJ: R$ 14.000,00', 14000], ['R$ 2282 + R$ 324,20 (insalubridade) + VT', 2282]];
    for (const [t, n] of casos) assert.equal(max(t), n, t);
});

test('hora e ano viram mês; "a partir de" não tem teto', () => {
    assert.equal(max('R$ 100/hora'), 22000);
    assert.equal(max('R$ 90 a R$ 100/hora'), 22000);
    assert.equal(max('R$ 120.000 por ano'), 10000);
    assert.equal(max('a partir de R$ 3.800,00'), Infinity);
});

test('benefício não é salário', () => {
    for (const t of ['A combinar', 'R$ 420 em média (cartão flexível)', 'PLR de até 2,5 salários', 'Comissão de 3% sobre as vendas', 'CLT + VR R$31 VT e Seguro de vida',
        'Salário a combinar + VR/VA 38,00/dia + P. Saúde', 'Pretensão salarial aberta; Ajuda de custo de R$ 1.500,00']) assert.equal(salarioDaVaga({ Salary: t, IsBR: true }), null, t);
    assert.equal(max('R$ 1.000,00 + R$ 200,00 de vale-transporte'), 1000);
    assert.equal(doPost('Benefícios: Vale-refeição de R$ 2.500,00 e PLR de R$ 1.600,00. CLT'), null);
    assert.equal(doPost('💰+ de R$ 800 milhões transacionados em 2024'), null);
});

test('sem o campo, lê o trecho do post que anuncia o salário', () => {
    assert.deepEqual(doPost('Vaga dev\n💰 Salário: R$ 5.000,00 CLT + benefícios\nVale-refeição: R$ 30,00 por dia'), { texto: 'R$ 5.000,00', maxMes: 5000 });
    assert.equal(doPost('Salário:\nR$ 6.500,00\nEnvie o currículo').maxMes, 6500);
    assert.equal(doPost('Bolsa-auxílio: R$ 1.000,00. Auxílio alimentação: R$ 300,00 por mês').maxMes, 1000);
});

test('outra moeda divulga o salário, mas não é comparada', () => {
    for (const [Salary, IsBR] of [['Até US$ 30,00 / hora', true], ['₹12–18 LPA', false], ['AED 7,000 – AED 8,000 per month', false], ['Portugal: €50/dia; Brazil: R$300/dia', true]]) {
        const s = salarioDaVaga({ Salary, IsBR });
        assert.ok(s, Salary);
        assert.equal(s.maxMes, null, Salary);
    }
    assert.equal(salarioDaVaga({ Salary: '6-Month Paid Internship', IsBR: false }), null);
});

test('o texto do salário nunca leva contato', () => {
    assert.doesNotMatch(salarioDaVaga({ Salary: 'R$ 5.000,00 enviar para rh@acme.com', IsBR: true }).texto, /@/);
});

const base = { Region: 'br', Areas: ['backend'] };
const vaga = (o) => ({ Id: 1, JobTitle: 'Desenvolvedor Backend Node', Email: 'rh@acme.com.br', Description: 'Vaga de backend com Node.', IsBR: true, Area: 'backend', CreatedAt: new Date(), ...o });

test('o salário mínimo filtra e, na dúvida, a vaga fica', () => {
    const p = { ...base, SalaryMin: 6000 };
    assert.equal(passesFilters(vaga({ Salary: 'R$ 4.000,00' }), p), false);
    assert.equal(passesFilters(vaga({ Salary: 'R$ 5.000 a R$ 7.000' }), p), true);
    assert.equal(passesFilters(vaga({ Salary: 'A combinar' }), p), true);
    assert.equal(passesFilters(vaga({ Salary: 'US$ 10/hora' }), p), true);
    assert.equal(passesFilters(vaga({ Salary: 'R$ 4.000,00' }), base), true, 'sem mínimo nada muda');
    assert.equal(foraDoSalario(vaga({ Salary: 'R$ 1.000,00' }), null), false);
});

test('"só com salário divulgado" tira quem não diz, e vale nos dois passos', () => {
    const p = { ...base, StrictSalary: true };
    const lista = [vaga({ Id: 1 }), vaga({ Id: 2, Salary: 'R$ 4.000,00' }), vaga({ Id: 3, Salary: 'US$ 30/hora' })];
    assert.deepEqual(candidatasDoPerfil(lista, p).map((v) => v.Id), [2, 3]);
    assert.deepEqual(candidatasDoPerfil(lista, { ...p, SalaryMin: 5000 }).map((v) => v.Id), [3]);
});

test('o segundo perfil tem o próprio salário e o corpo do PUT guarda os dois campos', () => {
    const c = camposDoPerfil({ salaryMin: '7000', strictSalary: true });
    assert.equal(c.SalaryMin, 7000);
    assert.equal(c.StrictSalary, true);
    assert.equal(dadosProprios(c).SalaryMin, 7000);
    assert.equal(perfilEfetivo({ SalaryMin: 9000, StrictSalary: true }, { Id: 1, Dados: {} }).SalaryMin, null, 'não herda do principal');
    const ids = variantesDoPerfil({ SalaryMin: 5000, StrictSalary: true }).map((v) => v.id);
    assert.ok(ids.includes('semSalario') && ids.includes('salarioMinimo'));
});
