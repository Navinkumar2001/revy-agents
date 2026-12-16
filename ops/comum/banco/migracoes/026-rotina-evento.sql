-- Rotinas disparadas por evento (ops/rotinas/fila.mjs). `rotina_fontes` guarda o estado da leitura de cada rotina
-- (quando foi consultada, falhas seguidas, se o dono já foi avisado, se a base de itens já existentes foi feita, hash do gatilho lido: se mudar, a base se refaz);
-- `rotina_itens` é a fila: um item por (rotina, item), com o Item original em `dados`.
-- `estado`: antes (existia quando a rotina nasceu, espera o dono decidir), fila, rodando, feito, falhou.
create table rotina_fontes (
  rotina text primary key,
  consultada bigint,
  falhas int not null default 0,
  avisada boolean not null default false,
  base_feita boolean not null default false,
  gatilho text
);
create table rotina_itens (
  rotina text not null,
  item text not null,
  dados jsonb not null,
  estado text not null,
  chegou bigint not null,
  retomar_em bigint,
  comecou bigint,
  terminou bigint,
  motivo text,
  tentativas int not null default 0,
  avisado_espera boolean not null default false,
  avisado_limite boolean not null default false,
  primary key (rotina, item)
);
create index rotina_itens_estado on rotina_itens (estado, chegou);
