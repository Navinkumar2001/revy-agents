-- O que o agente de Prospecção fez e não deixa rastro com hora nas outras tabelas: a troca de etapa do lead, o envio que o
-- despacho recusou e a fila parada por horário ou teto. Lido pelo "Trabalho" do chat do agente (ops/prospeccao/trabalho.mjs).
-- `dados` nunca leva telefone nem texto de lead.
create table prospeccao_eventos (
  id bigserial primary key,
  agente text not null,
  lead bigint references prospeccao_leads (id) on delete cascade,
  tipo text not null check (tipo in ('etapa', 'recusado', 'parado')),
  dados jsonb not null default '{}',
  em timestamptz not null default now()
);
create index prospeccao_eventos_do_agente on prospeccao_eventos (agente, em);
