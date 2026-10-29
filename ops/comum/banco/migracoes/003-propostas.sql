-- A fila de propostas (spec do banco, seção 1). Pendente é linha; aprovar grava na pasta da empresa e
-- commita como antes, e a linha fica como histórico, com o motivo quando é recusada.
create table propostas (
  id text primary key,
  pessoa text not null,
  tipo text not null default 'linha',
  estado text not null default 'pendente' check (estado in ('pendente', 'aprovada', 'recusada', 'expirada')),
  -- A proposta inteira, como o painel e o rascunho a leem.
  dados jsonb not null,
  motivo text,
  criada timestamptz not null,
  resolvida timestamptz,
  resolvida_por text
);
create index propostas_pendentes on propostas (criada, id) where estado = 'pendente';
