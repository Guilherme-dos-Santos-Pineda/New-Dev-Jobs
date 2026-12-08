-- Email com IA (08/12/2026): o envio que saiu com o parágrafo da IA fica marcado.
-- Conta as 10 do dia do Automático e aparece em Enviadas.
alter table "Applications" add column if not exists "EmailIa" boolean not null default false;
