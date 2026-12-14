import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exigeEstarNosEUA, vagaDaAmericaDoNorte } from '../services/classify.js';
import { passesFilters } from '../services/jobsQuery.js';

const presencial = { JobTitle: 'Software Engineer', Location: 'Phoenix, AZ', Description: 'Onsite role in Phoenix. Send your resume to jobs@acme.com', Email: 'jobs@acme.com', IsBR: false };
const remotoEUA = { JobTitle: 'Web Developer', Location: 'Remote - USA', Description: 'Remote. Must be authorized to work in the US.', Email: 'hr@acme.com', IsBR: false };
const remotoMundo = { JobTitle: 'Web Developer', Location: '', Description: 'Remote contract for a Texas-based consultancy (Austin, TX). Open to candidates anywhere in LATAM.', Email: 'hr@acme.com', IsBR: false };

test('presencial nos EUA exige estar lá', () => {
    assert.equal(vagaDaAmericaDoNorte(presencial), true);
    assert.equal(exigeEstarNosEUA(presencial), true);
});

test('remota "USA" ou que pede autorização de trabalho também exige', () => {
    assert.equal(exigeEstarNosEUA(remotoEUA), true);
});

test('remota que aceita LATAM ou qualquer lugar não exige', () => {
    assert.equal(vagaDaAmericaDoNorte(remotoMundo), true);
    assert.equal(exigeEstarNosEUA(remotoMundo), false);
});

test('vaga do Brasil, da Índia ou de Portugal nunca entra na regra', () => {
    assert.equal(exigeEstarNosEUA({ JobTitle: 'Dev', Location: 'São Paulo/SP', Description: 'presencial', IsBR: true }), false);
    assert.equal(exigeEstarNosEUA({ JobTitle: 'Java Dev', Location: 'Noida, India', Description: 'US shift, onsite' }), false);
    assert.equal(exigeEstarNosEUA({ JobTitle: 'Dev', Location: 'Lisboa, Portugal', Description: 'presencial' }), false);
});

test('o filtro esconde de quem não marcou e mostra para quem marcou', () => {
    const base = { Region: 'intl', Areas: [], Levels: [], Modalities: [] };
    const job = { ...presencial, Area: 'backend', Level: 'pleno', Skills: [] };
    assert.equal(passesFilters(job, { ...base }), false);
    assert.equal(passesFilters(job, { ...base, PodeTrabalharEUA: true }), true);
});
