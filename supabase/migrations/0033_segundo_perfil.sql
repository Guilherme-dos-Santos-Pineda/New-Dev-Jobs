-- 0033 (08/12/2026): segundo perfil (plano pago, pedido do dono).
--
-- Um perfil a mais por conta, com currículo, filtros e parte da cota do dia
-- próprios (ex.: "Dev · Brasil" e "Gestão · Exterior"). O perfil de sempre
-- ("Profiles") continua sendo o principal e não muda: as dezenas de lugares que
-- o leem seguem iguais. O extra guarda em "Dados" só o que é dele (áreas, níveis,
-- país, currículo...); o resto (contato, empresas bloqueadas) vem do principal.
-- Regra em backend/services/perfisLogic.js.
create table if not exists "PerfisExtras" (
    "Id" bigserial primary key,
    "UserId" uuid not null references "Users"("Id") on delete cascade,
    "Nome" text not null,
    -- Envios do dia que vão para este perfil; o principal fica com o resto.
    "Cota" integer not null default 10,
    "Dados" jsonb not null default '{}'::jsonb,
    "CreatedAt" timestamptz not null default now(),
    "UpdatedAt" timestamptz not null default now()
);
create index if not exists "PerfisExtras_UserId_idx" on "PerfisExtras" ("UserId");

-- Nome do perfil principal no seletor (vazio = nome automático pela área e país).
alter table "Profiles" add column if not exists "Nome" text;

-- De qual perfil saiu cada envio (vazio = principal). Enviadas mostra a etiqueta.
alter table "Applications" add column if not exists "PerfilId" bigint;
alter table "SendQueue" add column if not exists "PerfilId" bigint;
