-- Pedidos de aprovação antes de ação com efeito (ops/aprovacao/aprovacao.mjs). O registro inteiro vai em `dados`;
-- `estado` fica fora para o update condicional (um "sim" passa uma vez). Horários em ms, como no código.
create table aprovacoes (
  id text primary key,
  agente text not null,
  estado text not null,
  criado bigint not null,
  dados jsonb not null
);
create index aprovacoes_por_criado on aprovacoes (criado);
