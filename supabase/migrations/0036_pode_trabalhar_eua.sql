-- Vaga presencial nos EUA/Canadá, ou que pede cidadania/visto, só aparece para
-- quem marca que pode trabalhar lá (14/12/2026, robô de teste dos EUA).
alter table "Profiles" add column if not exists "PodeTrabalharEUA" boolean not null default false;
