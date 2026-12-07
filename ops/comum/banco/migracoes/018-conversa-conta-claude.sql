-- A conta do Claude da conversa (contas do Claude, parte 1): reabrir a conversa volta na mesma conta.
-- 015 a 017 ficam para a observabilidade; o migrar aceita o buraco.
alter table conversas add column if not exists conta_claude text;
