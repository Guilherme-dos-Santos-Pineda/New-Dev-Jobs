import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tipoDoLink, postDoHtml, vagaDoHtml, motivoSemVaga, podeColar } from '../services/colarLinkLogic.js';

test('tipoDoLink: post, vaga, curto e o que não é LinkedIn', () => {
    const p = tipoDoLink('https://br.linkedin.com/posts/fulana_vaga-activity-7533881577567653888-wfpm?utm_source=share');
    assert.deepEqual(p, { tipo: 'post', id: '7533881577567653888', url: 'https://www.linkedin.com/posts/fulana_vaga-activity-7533881577567653888-wfpm' });
    assert.equal(tipoDoLink('https://www.linkedin.com/feed/update/urn:li:activity:7533881577567653888/').id, '7533881577567653888');
    const v = tipoDoLink('https://www.linkedin.com/jobs/view/4497811524/?trk=eml-email_job_alert&refId=x');
    assert.deepEqual(v, { tipo: 'vaga', id: '4497811524', url: 'https://www.linkedin.com/jobs/view/4497811524/' });
    assert.equal(tipoDoLink('https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4489683621').id, '4489683621');
    assert.equal(tipoDoLink('https://lnkd.in/dAbC123').tipo, 'curto');
    assert.equal(tipoDoLink('https://www.gupy.io/vaga/1'), null);
    assert.equal(tipoDoLink('https://linkedin.com.golpe.xyz/posts/x-activity-7533881577567653888'), null);
    assert.equal(tipoDoLink('javascript:alert(1)'), null);
    assert.equal(tipoDoLink(''), null);
});

const htmlPost = (corpo) => `<html><script type="application/ld+json">{"@type":"BreadcrumbList"}</script>
<script type="application/ld+json">${JSON.stringify({
    '@context': 'http://schema.org', '@type': 'SocialMediaPosting',
    '@id': 'https://pt.linkedin.com/posts/fulana_vaga-activity-7533881577567653888',
    datePublished: '2026-12-02T12:18:18.928Z', articleBody: corpo,
    author: { name: 'Fulana RH', url: 'https://br.linkedin.com/in/fulana', '@type': 'Person' },
})}</script></html>`;

test('postDoHtml lê o JSON-LD do post público no formato do processarPosts', () => {
    const it = postDoHtml(htmlPost('Vaga Analista\nEnvie para rh@acme.com.br'), '1');
    assert.equal(it.id, '7533881577567653888'); // o da atividade, não o do link
    assert.match(it.content, /rh@acme\.com\.br/);
    assert.deepEqual(it.author, { name: 'Fulana RH', linkedinUrl: 'https://www.linkedin.com/in/fulana' });
    assert.equal(it.linkedinUrl, 'https://www.linkedin.com/posts/fulana_vaga-activity-7533881577567653888');
    assert.deepEqual(it.postedAt, { date: '2026-12-02T12:18:18.928Z' });
    assert.equal(postDoHtml('<html>faça login</html>', '1'), null);
});

test('vagaDoHtml lê o anúncio de convidado com o prefixo das vagas anunciadas', () => {
    const html = `<h2 class="top-card-layout__title font-sans">Gerente Comercial</h2>
<a class="topcard__org-name-link" href="x">  Acme &amp; Cia </a>
<span class="topcard__flavor topcard__flavor--bullet">Campinas, SP</span>
<div class="show-more-less-html__markup">Requisitos<br>Envie para <strong>vagas@acme.com</strong></div>`;
    const it = vagaDoHtml(html, '4497811524');
    assert.equal(it.id, 'vaga-4497811524');
    assert.equal(it.content, 'Gerente Comercial\nAcme & Cia\n📍 Local: Campinas, SP\nRequisitos\nEnvie para vagas@acme.com');
    assert.equal(vagaDoHtml('<html></html>', '1'), null);
});

test('motivo e teto por conta', () => {
    assert.match(motivoSemVaga({ semEmail: 1 }), /não tem email/);
    assert.match(motivoSemVaga({ rejeitados: 1 }), /bloqueado/);
    const agora = Date.now();
    assert.equal(podeColar(Array(20).fill(agora - 1000), agora).ok, false);
    assert.equal(podeColar(Array(20).fill(agora - 90000000), agora).ok, true); // de ontem não conta
});
