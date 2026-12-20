-- Avisos dos agentes (ops/operacao/aviso-de-agente.mjs).
-- `vendo`: a conversa que o painel visível daquele aparelho mostra. Com ela na tela, o aviso dessa conversa não vira push.
alter table push_inscricoes add column vendo text;
-- "Me avisar" da gaveta de ajustes: o que vira push, por pessoa e agente. Sem linha vale 'precisa'. Vale em todos os aparelhos
-- da pessoa; o sino e o Telegram não mudam.
create table avisos_preferencias (
  pessoa text not null,
  agente text not null,
  nivel text not null check (nivel in ('tudo', 'precisa', 'nada')),
  primary key (pessoa, agente)
);
