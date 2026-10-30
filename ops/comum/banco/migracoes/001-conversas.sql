-- Histórico das conversas por pessoa, do painel e do WhatsApp (spec do banco, seção 2).
-- "Apagar conversa" só marca oculta. As mensagens são regravadas por inteiro a cada salvar:
-- a última gravação vence.
create table conversas (
  id uuid primary key,
  pessoa text not null,
  canal text not null default 'painel' check (canal in ('painel', 'whatsapp')),
  titulo text not null default '',
  projeto text,
  criada timestamptz not null default now(),
  atualizada timestamptz not null default now(),
  oculta boolean not null default false
);
create index conversas_da_pessoa on conversas (pessoa, atualizada desc) where not oculta;

create table mensagens (
  conversa uuid not null references conversas (id) on delete cascade,
  ordem integer not null,
  papel text not null check (papel in ('user', 'assistant')),
  texto text not null,
  -- O resto do que o painel desenha (skill, anexos, passos, aprovações).
  dados jsonb not null default '{}',
  primary key (conversa, ordem)
);
create index mensagens_busca on mensagens using gin (to_tsvector('portuguese', texto));
