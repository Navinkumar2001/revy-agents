-- Busca por palavra na pasta da empresa e nos arquivos de projeto (spec do agente da empresa, seção 4).
-- Uma linha por arquivo, com o texto extraído. `assinatura` (tamanho e data) evita extrair de novo o que não mudou;
-- `busca_estado` guarda o HEAD do git já indexado, para o timer só varrer a pasta quando o git mexeu.
-- Quem pode ver cada arquivo não é guardado aqui: o podeVer decide na hora da consulta.
create table busca_arquivos (
  caminho text primary key,
  assinatura text not null,
  texto text not null,
  indexado timestamptz not null default now()
);
create index busca_arquivos_busca on busca_arquivos using gin (to_tsvector('portuguese', texto));

create table busca_estado (
  chave text primary key,
  valor text not null
);
