-- Vínculo sessão do gateway -> rotina em execução (ops/aprovacao/rotinas.mjs). O timer grava antes de chamar o
-- gateway; o gancho do plugin consulta para saber que a chamada é de rotina. `puladas` são as tools
-- barradas por não estarem na lista; `aguardando`, o pedido de "sim" aberto de uma ação arriscada.
create table rotinas_em_execucao (
  sessao text primary key,
  cron text not null,
  pessoa text not null,
  puladas jsonb not null default '[]',
  aguardando text,
  criada bigint not null
);
