-- Agente de Prospecção, entrega 1: leads, conversas, envios, nichos, textos, rodadas, pendências e buscas.
-- O `prospeccao_controle` vem na entrega 2a.

-- Um lead: a `etapa` antiga de 10 valores (ops/prospeccao/etapas.mjs), as marcas e os campos do card.
create table prospeccao_leads (
  id bigserial primary key,
  agente text not null,
  canal text check (canal in ('whatsapp', 'instagram')),
  place_id text,
  instagram text,
  telefone text,
  -- DDD + 8 dígitos (chaveTelefone): o jid do WhatsApp no RS vem sem o 9 extra.
  chave_telefone text,
  -- Duplicata vinda da migração: fica, com a marca, e fora do índice único do telefone.
  telefone_repetido boolean not null default false,
  nicho text,
  nome text not null,
  nome_exibicao text,
  artigo text check (artigo in ('do', 'da', 'de')),
  cidade text,
  categoria text,
  site text,
  endereco text,
  nota numeric,
  avaliacoes int,
  foto text,
  grupo text check (grupo in ('sem-site', 'site-fraco')),
  motivo text,
  etapa text not null default 'fila'
    check (etapa in ('fila', 'abordada', 'respondeu', 'viu-exemplo', 'viu-print', 'negociando', 'call', 'entrada-paga', 'entregue', 'perdido')),
  motivo_perda text,
  preco_atual int,
  assumida boolean not null default false,
  aguardando_dono jsonb,
  previa jsonb,
  print jsonb,
  abordada_em timestamptz,
  lembrete_em timestamptz,
  follow_up_em timestamptz,
  exemplo_em timestamptz,
  print_em timestamptz,
  ultima_dela_em timestamptz,
  audio_em timestamptz,
  resposta_de text check (resposta_de in ('gente', 'automatica')),
  enviadas_pela_ia jsonb not null default '[]',
  notas text not null default '',
  importado boolean not null default false,
  criado timestamptz not null default now(),
  atualizado timestamptz not null default now()
);
-- Únicos na instalação, não por agente.
create unique index prospeccao_leads_place_id on prospeccao_leads (place_id) where place_id is not null;
create unique index prospeccao_leads_telefone on prospeccao_leads (chave_telefone) where chave_telefone is not null and not telefone_repetido;
create unique index prospeccao_leads_instagram on prospeccao_leads (lower(instagram)) where instagram is not null;
create index prospeccao_leads_do_agente on prospeccao_leads (agente, etapa);

-- Uma conversa por jid (inclusive @lid). `lida_ate` é o ts da última mensagem já lida.
create table prospeccao_conversas (
  id bigserial primary key,
  agente text not null,
  jid text not null,
  lead bigint references prospeccao_leads (id) on delete set null,
  telefone text,
  nome text,
  lida_ate bigint,
  unique (agente, jid)
);
create index prospeccao_conversas_do_lead on prospeccao_conversas (lead);

-- `servidor` = { papel, rodada } quando a mensagem saiu pelo servidor; null quando foi o dono ou ela.
create table prospeccao_mensagens (
  id bigserial primary key,
  conversa bigint not null references prospeccao_conversas (id) on delete cascade,
  msg_id text not null,
  de_mim boolean not null,
  texto text,
  ts bigint not null,
  ao_vivo boolean not null default false,
  servidor jsonb,
  unique (conversa, msg_id)
);
create index prospeccao_mensagens_da_conversa on prospeccao_mensagens (conversa, ts);

-- A fila de envio e o histórico. `data` é o dia de SP em que saiu (o teto conta por ela).
create table prospeccao_envios (
  id bigserial primary key,
  agente text not null,
  canal text check (canal in ('whatsapp', 'instagram')),
  lead bigint references prospeccao_leads (id),
  tipo text not null check (tipo in ('abertura', 'lembrete', 'follow-up', 'previa', 'resposta', 'segunda')),
  modelo text,
  texto text,
  nicho text,
  rodada bigint,
  -- O id (prospeccao_mensagens) da última mensagem dela que a rodada viu: mais nova que ele recusa a resposta.
  ate_mensagem bigint,
  estado text not null default 'na-fila' check (estado in ('na-fila', 'enviando', 'enviado', 'recusado', 'ensaio')),
  motivo text,
  data date,
  confirmado boolean not null default false,
  chave_importacao text,
  unique (agente, chave_importacao)
);
create index prospeccao_envios_do_agente on prospeccao_envios (agente, estado);

create table prospeccao_nichos (
  id bigserial primary key,
  agente text not null,
  slug text not null,
  nome text not null,
  estado text not null default 'rascunho' check (estado in ('rascunho', 'ativo', 'pausado')),
  versao int not null default 1,
  ordem int not null default 0,
  dados jsonb not null default '{}',
  criado timestamptz not null default now(),
  atualizado timestamptz not null default now(),
  unique (agente, slug)
);

-- Listas do agente inteiro: franquias, região aceita, cidades padrão, ignorar.
create table prospeccao_agentes (
  agente text primary key,
  listas jsonb not null default '{}',
  atualizado timestamptz not null default now()
);

-- Textos longos versionados: só o painel grava; desfazer é voltar uma versão.
create table prospeccao_textos (
  id bigserial primary key,
  agente text not null,
  chave text not null,
  versao int not null,
  texto text not null,
  autor text not null,
  criado timestamptz not null default now(),
  unique (agente, chave, versao)
);

create table prospeccao_rodadas (
  id bigserial primary key,
  agente text not null,
  pessoa text,
  tipo text not null check (tipo in ('pedido', 'respostas', 'construtor')),
  estado text not null default 'na-fila' check (estado in ('na-fila', 'rodando', 'pronta', 'interrompida', 'falhou')),
  conversa uuid,
  pedido text,
  jids jsonb,
  resposta text,
  resumo text,
  erro text,
  token_hash text,
  fez boolean not null default false,
  criada timestamptz not null default now(),
  inicio timestamptz,
  fim timestamptz
);
create index prospeccao_rodadas_do_agente on prospeccao_rodadas (agente, estado);
-- Um pedido do dono por vez por agente: o segundo (duplo clique) dá 23505, que o `pedir` traduz em 409.
create unique index prospeccao_rodadas_um_pedido on prospeccao_rodadas (agente) where tipo = 'pedido' and estado in ('na-fila', 'rodando');

create table prospeccao_pendencias (
  id bigserial primary key,
  agente text not null,
  tipo text not null check (tipo in ('nicho', 'texto', 'envio', 'pix', 'call')),
  estado text not null default 'aberta' check (estado in ('aberta', 'aprovada', 'recusada')),
  dados jsonb not null default '{}',
  rodada bigint,
  criada timestamptz not null default now(),
  decidida timestamptz,
  decidida_por text
);
create index prospeccao_pendencias_do_agente on prospeccao_pendencias (agente, estado);

create table prospeccao_buscas (
  id bigserial primary key,
  agente text not null,
  nicho text not null,
  cidades jsonb not null default '[]',
  estado text not null default 'na-fila' check (estado in ('na-fila', 'rodando', 'pronta', 'falhou', 'interrompida')),
  contagens jsonb,
  erro text,
  rodada bigint,
  criada timestamptz not null default now(),
  inicio timestamptz,
  fim timestamptz
);
create index prospeccao_buscas_do_agente on prospeccao_buscas (agente, id);
