-- "Só vagas com salário divulgado" (28/12/2026, pedido de usuário). Desligada por
-- padrão: só ~14% das vagas dizem o salário. O mínimo já existe em "SalaryMin".
alter table "Profiles" add column if not exists "StrictSalary" boolean not null default false;
