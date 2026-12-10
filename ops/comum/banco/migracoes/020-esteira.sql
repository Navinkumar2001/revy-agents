-- Esteira do agente Desenvolvedor: um card por pedido (do grill à PR) e o diário de eventos de cada card.
create table esteira_cards (
  numero bigserial primary key,
  agente text not null,
  pessoa text not null,
  repo text not null,
  projeto text not null,
  conta text,
  titulo text not null,
  pedido text not null,
  tipo text check (tipo in ('feature', 'bug', 'refactor')),
  tamanho text check (tamanho in ('pequeno', 'medio', 'grande')),
  -- Nulo até o grill fechar; false pula a etapa de Design.
  tela boolean,
  estado text not null default 'grill'
    check (estado in ('grill', 'spec-para-aprovar', 'na-fila', 'fazendo', 'travou', 'pr-pronta', 'feito', 'cancelado')),
  motivo text,
  etapa text not null default 'grill',
  volta int not null default 0,
  sem_progresso int not null default 0,
  subcard int not null default 0,
  falhas jsonb not null default '{}',
  conversa uuid not null unique,
  sessao uuid,
  despacho text,
  pid int,
  retomar_em timestamptz,
  -- Ligada pelo recuperar (painel reiniciou com a etapa rodando), desligada quando a etapa reinicia.
  retomar boolean not null default false,
  branch text,
  pr text,
  criado timestamptz not null default now(),
  atualizado timestamptz not null default now(),
  fim timestamptz,
  -- Preenchida pela limpeza da pasta do card, 7 dias depois do fim.
  limpo_em timestamptz
);
create index esteira_cards_do_agente on esteira_cards (agente, estado);

create table esteira_eventos (
  id bigserial primary key,
  card bigint not null references esteira_cards (numero) on delete cascade,
  quando timestamptz not null default now(),
  tipo text not null,
  dados jsonb not null default '{}'
);
create index esteira_eventos_do_card on esteira_eventos (card, id);
-- Duas respostas à mesma pergunta (dois cliques): só a primeira grava.
create unique index esteira_resposta_unica on esteira_eventos (card, (dados->>'id')) where tipo = 'resposta';
