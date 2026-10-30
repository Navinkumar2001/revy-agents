-- Custo de cada resposta do painel (o costUsd que o gateway devolve), para o total da conversa, o do mês e
-- o teto do Claude por pessoa (spec do banco, seção 6). A conversa guarda o modelo e o esforço escolhidos.
create table gastos (
  id bigserial primary key,
  pessoa text not null,
  conversa uuid,
  modelo text not null,
  custo numeric(12, 6) not null default 0,
  criado timestamptz not null default now()
);
create index gastos_da_pessoa on gastos (pessoa, criado);

alter table conversas add column modelo text, add column esforco text;
