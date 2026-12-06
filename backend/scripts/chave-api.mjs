// Chave pessoal do MCP / API (teste de 06/12/2026, só o dono).
//
//   node backend/scripts/chave-api.mjs <email-do-dono> [arquivo]   cria uma chave nova
//   node backend/scripts/chave-api.mjs --revogar                    apaga todas (desliga o teste)
//
// A chave sai UMA vez: no arquivo indicado ou na tela. No banco fica só o hash.
// Vale em até 1 minuto em produção (cache de services/apiChave.js).
import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import sql from '../lib/sql.js';
import { config } from '../config.js';
import { gerarChave, hashDaChave } from '../services/apiChaveLogic.js';

const [arg, arquivo] = process.argv.slice(2);
try {
    if (arg === '--revogar') {
        await sql`delete from "AppSettings" where "Key" = 'apiChaves'`;
        console.log('Todas as chaves revogadas. O MCP para de aceitar em até 1 minuto.');
    } else {
        if (!arg || !config.isAdminEmail(arg)) throw new Error('Passe o email do dono (um dos ADMIN_EMAILS).');
        const [u] = await sql`select "Id" from "Users" where lower("Email") = lower(${arg})`;
        if (!u) throw new Error('Conta não encontrada.');
        const chave = gerarChave();
        const [r] = await sql`select "Value" from "AppSettings" where "Key" = 'apiChaves'`;
        const chaves = { ...(r?.Value || {}), [hashDaChave(chave)]: { userId: u.Id, criadaEm: new Date().toISOString() } };
        await sql`
            insert into "AppSettings" ("Key", "Value", "UpdatedBy", "UpdatedAt")
            values ('apiChaves', ${sql.json(chaves)}, ${arg}, now())
            on conflict ("Key") do update set "Value" = excluded."Value", "UpdatedBy" = excluded."UpdatedBy", "UpdatedAt" = now()`;
        const comando = `claude mcp add --transport http newdevjobs https://newdevjobs.xyz/api/mcp --header "Authorization: Bearer ${chave}"`;
        const texto = `Chave do MCP do New Dev Jobs (não compartilhe):\n${chave}\n\nClaude Code:\n${comando}\n`;
        if (arquivo) { writeFileSync(arquivo, texto); console.log(`Chave criada e gravada em ${arquivo}`); } else console.log(texto);
    }
} catch (e) {
    console.error(e.message);
    process.exitCode = 1;
} finally {
    await sql.end();
}
