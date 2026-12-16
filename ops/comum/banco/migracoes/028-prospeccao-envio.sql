-- Agente de Prospecção, entrega 2a: controle do envio, avisos do sino e colunas da fila de envio.

-- Uma linha por agente. `rodizio` guarda a última variação usada por chave de modelo.
create table prospeccao_controle (
  agente text primary key,
  envio_ligado boolean not null default false,
  envio_ligado_em timestamptz,
  trava_ate timestamptz,
  pausado boolean not null default false,
  despertador jsonb not null default '{}',
  rodizio jsonb not null default '{}',
  atualizado timestamptz not null default now()
);

-- `lead` nulo = aviso do agente (ex.: desconectado). Um aviso aberto por lead e tipo.
create table prospeccao_avisos (
  id bigserial primary key,
  agente text not null,
  lead bigint references prospeccao_leads (id) on delete cascade,
  tipo text not null check (tipo in ('respondeu', 'esperando', 'desistiu', 'sem-print', 'sem-link', 'desconectado', 'nao-enviado')),
  criado timestamptz not null default now(),
  atualizado timestamptz not null default now(),
  visto timestamptz,
  visto_por text
);
create unique index prospeccao_avisos_do_lead on prospeccao_avisos (lead, tipo) where visto is null and lead is not null;
create unique index prospeccao_avisos_do_agente on prospeccao_avisos (agente, tipo) where visto is null and lead is null;
create index prospeccao_avisos_abertos on prospeccao_avisos (agente, visto);

alter table prospeccao_envios
  add column criado timestamptz not null default now(),
  add column enviado_em timestamptz,
  add column pendencia bigint,
  add column imagem text,
  add column variacao smallint,
  add column msg_id text,
  add column aprovado boolean not null default false,
  -- Espera: antes dessa hora o envio não sai da fila.
  add column ate timestamptz;
create index prospeccao_envios_da_fila on prospeccao_envios (agente, estado, criado);
-- Um envio aberto por lead e tipo: duas rodadas ao mesmo tempo não enfileiram a mesma mensagem duas vezes.
create unique index prospeccao_envios_um_aberto on prospeccao_envios (lead, tipo) where estado in ('na-fila', 'enviando', 'ensaio');
