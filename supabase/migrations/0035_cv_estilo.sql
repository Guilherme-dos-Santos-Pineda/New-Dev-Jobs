-- Aparência do currículo da IA (só no "Automático + IA", 09/12/2026): fonte, tamanho,
-- layout, cor, espaçamento e ordem das seções, mais o contador de pedidos do dia à IA.
-- Formato em backend/services/cvEstiloLogic.js: { "estilo": {...}, "usos": { "dia": "AAAA-MM-DD", "n": 0 } }.
alter table "Users" add column if not exists "CvEstilo" jsonb;
