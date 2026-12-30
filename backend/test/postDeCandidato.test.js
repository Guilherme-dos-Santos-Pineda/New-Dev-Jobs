import test from 'node:test';
import assert from 'node:assert/strict';
import { postDeCandidato } from '../services/postDeCandidato.js';
import { areaDaVaga, areaForaDeTI, vagaDeLideranca, naoEVaga } from '../services/classify.js';
import { passesFilters } from '../services/jobsQuery.js';
import { vagaDoPost } from '../services/vagasPorLink.js';

// Textos inventados, no formato dos posts reais que viraram vaga por engano (29/12/2026).
const CANDIDATOS = [
    'Olá rede! Atualizei meu portfólio.\n\nEstou aberto a:\n✅ Oportunidades Júnior (Frontend, Backend)\n✅ Freelance\n\n📍 Remoto\n📧 fulano@gmail.com\n\n#VagasTI #OpenToWork',
    'Oi boa tarde, ainda estou à procura de algumas vagas, deixo aqui meu currículo. fulano@gmail.com #opentowork',
    '🦋 Olá, gente! Sou estudante e estou em busca da minha primeira oportunidade de estágio na área de TI.',
    'Meu nome é Fulano, sou da hotelaria. Busco uma oportunidade como recepcionista, escala 12x36.',
    'Amigos, estou há meses sem trabalho. Sou engenheiro de software, me indique para uma vaga. #Hiring',
    "#OpenToWork Hello recruiters & hiring managers, I’m currently exploring new opportunities as a Senior .NET Developer.",
    "I am actively looking for full-time entry-level opportunities as a Software Developer.",
    '¡Hola a todos! Me encuentro en la búsqueda activa de oportunidades laborales como técnico de soporte.',
    '𝗘𝘀𝘁𝗼𝘂 𝗲𝗺 𝗯𝘂𝘀𝗰𝗮 𝗱𝗲 𝘂𝗺𝗮 𝗻𝗼𝘃𝗮 𝗼𝗽𝗼𝗿𝘁𝘂𝗻𝗶𝗱𝗮𝗱𝗲 como desenvolvedor.',
];

// O que mais se parece com candidato e é vaga: apagar uma destas é o erro caro.
const VAGAS = [
    'Vaga: Dev Java. Marque alguém que está em busca de recolocação! rh@acme.com.br',
    'Se você está em busca de novas oportunidades, esse post pode ser para você! rh@acme.com.br',
    'Estou em busca de profissionais SAP para uma oportunidade híbrida. rh@acme.com.br',
    'Estou em busca de talentos para oportunidades com início urgente! rh@acme.com.br',
    'Procurando uma nova oportunidade? A Acme está contratando. rh@acme.com.br',
    'Oportunidade | Analista de Redes Sênior. Híbrido. rh@acme.com.br #vagasti #opentowork',
    "We're hiring! I'm looking for an experienced Technical Project Manager to lead a remote project.",
    'I am seeking experienced AWS developers for a contract position with one of my clients.',
    '“Estou feliz no meu emprego, não estou buscando uma nova oportunidade.” Ouço isso sempre. Vaga: Gerente Comercial.',
    'Estou com uma oportunidade de Dev Front-end. Interessados: rh@acme.com.br',
    'Buscamos dev React. No email, escreva "autorizo guardar meu currículo". rh@acme.com.br',
    'Estou buscando uma pessoa organizada. Procuro alguém que goste de desafios. rh@acme.com.br',
    'Estou contratando! Se ninguém servir, sigo em busca de uma oportunidade de achar o time. Envie seu currículo.',
    '', null,
];

test('post de quem procura emprego é reconhecido', () => {
    for (const t of CANDIDATOS) assert.equal(postDeCandidato(t), true, t);
});

test('vaga de verdade com palavras parecidas continua sendo vaga', () => {
    for (const t of VAGAS) assert.equal(postDeCandidato(t), false, String(t));
});

test('post de candidato não entra no feed, em área fora de TI nem em liderança', () => {
    const job = { JobTitle: 'Desenvolvedor de Software', Description: CANDIDATOS[0], Skills: ['React'], Email: 'fulano@gmail.com', AiClassification: 'job' };
    assert.equal(naoEVaga(job), true);
    assert.equal(areaDaVaga(job), 'nontech');
    assert.equal(passesFilters(job, null), false);
    assert.equal(passesFilters(job, { Areas: ['dev'] }), false);
    const chefe = { ...job, JobTitle: 'Gerente Comercial' };
    assert.equal(areaForaDeTI(chefe), null);
    assert.equal(vagaDeLideranca(chefe), false);
    assert.notEqual(areaDaVaga({ ...job, Description: VAGAS[5] }), 'nontech');
});

test('nem em Vagas por link', () => {
    const post = (Content) => ({ Id: 1, LinkedinId: '7519924240058449921', Content, PostedAt: new Date() });
    assert.equal(vagaDoPost(post('Desenvolvedor Front-end React\nEstou em busca de uma oportunidade. Portfólio: https://lnkd.in/abc')), null);
    assert.ok(vagaDoPost(post('Vaga: Desenvolvedor Front-end React\nCandidate-se: https://lnkd.in/abc')));
});
