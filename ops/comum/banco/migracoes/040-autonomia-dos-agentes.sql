-- O que cada agente faz sem perguntar (regra em ops/aprovacao/autonomia.mjs). Mora aqui, e não em config/agentes.json, para um
-- arquivo editado ou um git pull não ligarem nada.
-- `nascido`: o criadoEm do agente. Um agente apagado e criado de novo com o mesmo id não herda nada do antigo.
create table autonomia_agentes (
  agente text not null,
  nascido text not null default '',
  por text not null,
  quando timestamptz not null default now(),
  primary key (agente, nascido)
);
-- "Sempre deixar": a ação, na conta em que ela foi liberada, para aquele agente.
create table autonomia_sempre (
  agente text not null,
  nascido text not null default '',
  conta text not null,
  acao text not null,
  apelido text not null default '',
  por text not null,
  quando timestamptz not null default now(),
  primary key (agente, nascido, conta, acao)
);
-- Quem mudou o quê e quando. Fica mesmo depois que o agente é apagado.
create table autonomia_historico (
  id bigserial primary key,
  agente text not null,
  mudanca text not null check (mudanca in ('ligou', 'desligou', 'sempre', 'voltou-a-perguntar', 'apagou')),
  acao text,
  conta text,
  por text not null,
  quando timestamptz not null default now()
);
-- Para onde o agente pode mandar sem perguntar. Um escopo por linha:
--   entrada:<pessoa>[--agente]@<nascido>  o que a pessoa viu no cartão e aprovou, na conta `conta`
--   conversa:<pessoa>:<conversa>          o que a pessoa digitou naquela conversa (sem conta)
create table destinos_conhecidos (
  escopo text not null,
  conta text not null default '',
  destino text not null,
  quando timestamptz not null default now(),
  primary key (escopo, conta, destino)
);
create index destinos_conhecidos_quando on destinos_conhecidos (quando) where escopo like 'conversa:%';
-- Como a ação passou, para o dono ler na ficha da pessoa. Vazio: leitura, ou ação que não pede o "sim".
alter table registro_uso add column passou text check (passou in ('sozinho', 'sempre', 'aprovado'));
