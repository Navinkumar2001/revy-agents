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
-- Como a ação passou, para o dono ler na ficha da pessoa. Vazio: leitura, ou ação que não pede o "sim".
alter table registro_uso add column passou text check (passou in ('sozinho', 'sempre', 'aprovado'));
-- De qual conta saiu e para onde foi, só em ação com efeito. O conteúdo segue fora: dele fica o hash.
alter table registro_uso add column conta text;
alter table registro_uso add column destino text;
-- O id da chamada no motor. O Claude Code só sabe se deu certo depois, e acerta a linha por ele.
alter table registro_uso add column chamada text;
create index registro_uso_por_chamada on registro_uso (chamada) where chamada is not null;
