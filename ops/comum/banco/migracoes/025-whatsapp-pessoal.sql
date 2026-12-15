-- WhatsApp pessoal (ops/conexoes/whatsapp-pessoal): a conta da própria pessoa que o agente dela consulta. Toda linha leva
-- a pessoa e o número ligado (`conta`): trocar de número não mistura conversas. Guardado por 90 dias; fora do backup.
create table if not exists whatsapp_pessoal_contas (
  pessoa text primary key,
  conta text not null,
  ligada timestamptz not null default now()
);

create table if not exists whatsapp_pessoal_contatos (
  pessoa text not null,
  conta text not null,
  id text not null,
  lid text,
  nome text,
  apelido text,
  primary key (pessoa, conta, id)
);
create index if not exists whatsapp_pessoal_contatos_lid on whatsapp_pessoal_contatos (pessoa, conta, lid) where lid is not null;

-- `temporaria`: segundos das mensagens que somem, quando a conversa está assim (nada dela é guardado).
create table if not exists whatsapp_pessoal_conversas (
  pessoa text not null,
  conta text not null,
  id text not null,
  nome text,
  temporaria integer not null default 0,
  primary key (pessoa, conta, id)
);

create table if not exists whatsapp_pessoal_mensagens (
  pessoa text not null,
  conta text not null,
  conversa text not null,
  id text not null,
  de_mim boolean not null,
  autor text,
  apelido text,
  quando timestamptz not null,
  tipo text not null,
  texto text,
  primary key (pessoa, conta, conversa, id)
);
create index if not exists whatsapp_pessoal_mensagens_conversa on whatsapp_pessoal_mensagens (pessoa, conta, conversa, quando desc);
create index if not exists whatsapp_pessoal_mensagens_quando on whatsapp_pessoal_mensagens (quando);

-- Um envio por "sim": o id da aprovação é a chave, então o mesmo sim não manda duas mensagens. Também conta o teto por hora.
create table if not exists whatsapp_pessoal_envios (
  aprovacao text primary key,
  pessoa text not null,
  conta text not null,
  conversa text not null,
  quando timestamptz not null default now(),
  enviada boolean not null default false
);
create index if not exists whatsapp_pessoal_envios_pessoa on whatsapp_pessoal_envios (pessoa, quando desc);

-- Quando o agente leu o WhatsApp da pessoa, sem dizer o quê: a resposta dele nessa hora fica fora da busca e da reflexão da noite.
create table if not exists whatsapp_pessoal_leituras (
  pessoa text not null,
  quando timestamptz not null default now()
);
create index if not exists whatsapp_pessoal_leituras_pessoa on whatsapp_pessoal_leituras (pessoa, quando desc);
