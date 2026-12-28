#!/usr/bin/env node
// Confere que o corte barato de getMatches() não esconde nenhuma vaga que o
// filtro autoritativo em JS (passesFilters, varrendo a tabela inteira) aprovaria.
//
//   node backend/scripts/check-feed-parity.mjs
//
// Rode SEMPRE que mexer em passesFilters, em classify.js ou na consulta de
// candidatasDoPerfil. É o único jeito de pegar a falha desta arquitetura, que é
// silenciosa: o corte fica um pouco mais restritivo que o JS e vaga boa some do
// feed sem erro, sem log e sem ninguém perceber.
//
// "perdidas" só é aceitável quando o teto de MATCHES_MAX linhas entra em ação.
import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '.');
dotenv.config({ path: resolve(ROOT, '../../.env') });
const { default: sql } = await import('../lib/sql.js');
const { getMatches, invalidateMatches, passesFilters } = await import('../services/jobsQuery.js');
const { feedbackDisponivel } = await import('../services/jobFeedback.js');
const { enderecos, marcasDaVaga, contatadosRecentes } = await import('../services/mesmoRecrutador.js');
const { emailsBloqueados, emailsQueVoltaramPara } = await import('../services/emailVoltou.js');
const bloqueados = await emailsBloqueados();
const { vagaDentroDaIdade } = await import('../config/idadeVaga.js');

const todas = await sql`select * from "Jobs" order by "CreatedAt" desc, "Id" desc`;
console.log(`base: ${todas.length} vagas\n`);
const users = await sql`select u."Id", u."Email" from "Users" u join "Profiles" p on p."UserId"=u."Id"`;

let falhas = 0;
for (const u of users) {
    const [profile] = await sql`select * from "Profiles" where "UserId"=${u.Id}`;
    const aplicadas = new Set((await sql`select "JobId" from "Applications" where "UserId"=${u.Id}`).map(r=>String(r.JobId)));
    // 👎 do usuário sai do feed, igual a "já enviada" (migration 0017; sem ela, nada).
    if (await feedbackDisponivel()) for (const r of await sql`select "JobId" from "JobFeedback" where "UserId"=${u.Id} and "Voto"=-1`) aplicadas.add(String(r.JobId));
    const meusVoltaram = await emailsQueVoltaramPara(u.Id);
    // Referencia: caminho ANTIGO (varredura completa em JS)
    const ref = new Set(todas
        // Post com mais de 6 meses sai na leitura do feed (config/idadeVaga.js, 25/11/2026).
        .filter(j => j.Email && !aplicadas.has(String(j.Id)) && vagaDentroDaIdade(j))
        // "Esse email voltou" (emailVoltou.js): vaga com o email inteiro bloqueado, ou avisado por ela, sai.
        .filter(j => !enderecos(j.Email).every(e => bloqueados.has(e) || meusVoltaram.has(e)))
        .filter(j => passesFilters(j, profile))
        .map(j => String(j.Id)));

    invalidateMatches(u.Id);
    const feed = await getMatches(u.Id);
    const novo = new Set(feed.map(m => String(m.id)));

    // Uma vaga por recrutador (services/mesmoRecrutador.js): a que sobrou ou o
    // contato recente explicam a ausência das outras. Não é perda.
    // Mesmo recrutador = endereço em comum OU mesmo cargo no mesmo domínio (chavesDaVaga).
    const recrutadorCoberto = new Set([...feed.flatMap(m => marcasDaVaga(m.title, m.email)), ...await contatadosRecentes(u.Id)]);
    const porId = new Map(todas.map(j => [String(j.Id), j]));
    const perdidas = [...ref].filter(id => !novo.has(id) && !marcasDaVaga(porId.get(id)?.JobTitle, porId.get(id)?.Email).some(e => recrutadorCoberto.has(e)));
    // Vaga que entrou na base durante a conferência não está em `todas`: não é extra.
    const extras   = [...novo].filter(id => !ref.has(id) && porId.has(id));
    const capado   = ref.size > 1500;
    const ok = extras.length === 0 && (perdidas.length === 0 || capado);
    if (!ok) falhas++;
    console.log(`${ok?'✅':'❌'} ${u.Email.slice(0,28).padEnd(28)} antigo=${String(ref.size).padStart(4)} novo=${String(novo.size).padStart(4)} perdidas=${perdidas.length} extras=${extras.length}${capado?' (teto de 1500)':''}`);
    if (extras.length) console.log('   extras (novo trouxe o que o JS barra):', extras.slice(0,5));
    if (perdidas.length && !capado) console.log('   PERDIDAS:', perdidas.slice(0,5));
}
console.log(falhas ? `\n❌ ${falhas} divergencia(s)` : '\n✅ paridade total');
await sql.end();
