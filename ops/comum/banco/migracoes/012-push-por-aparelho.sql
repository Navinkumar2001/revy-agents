-- Presença por aparelho (ops/operacao/push.mjs): o painel visível num aparelho segura o push só para ele.
-- Antes valia por pessoa: uma aba esquecida no PC calava o celular. A tabela presenca deixa de ser lida.
alter table push_inscricoes add column visto bigint;
