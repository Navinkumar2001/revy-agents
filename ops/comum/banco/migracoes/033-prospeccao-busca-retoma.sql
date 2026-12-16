-- A Busca enche a Fila cidade por cidade e é retomada quando o painel reinicia no meio (ops/prospeccao/busca.mjs).
-- cidade_atual: índice em `cidades` da cidade em andamento (null fora de rodando).
-- cidades_feitas: quantas cidades, na ordem, já tiveram os leads gravados; a retomada começa da seguinte.
-- colhidas: índices das cidades em que o gosom saiu com código 0; o out.csv delas é reaproveitado na retomada.
-- retomadas: quantas vezes a busca foi retomada depois de cair rodando; passou do teto, vira `falhou`.
alter table prospeccao_buscas
  add column cidade_atual integer,
  add column cidades_feitas integer not null default 0,
  add column colhidas jsonb not null default '[]',
  add column retomadas integer not null default 0;
