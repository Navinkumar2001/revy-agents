-- Registro de uso (ops/operacao/uso.mjs): quem usou qual tool ou script, se leu ou escreveu e no que deu.
-- Dos argumentos fica só o hash: o registro não guarda o que a pessoa mandou.
create table registro_uso (
  id bigserial primary key,
  pessoa text not null,
  tipo text not null check (tipo in ('tool', 'script')),
  alvo text not null,
  modo text not null check (modo in ('leitura', 'escrita')),
  resultado text not null check (resultado in ('ok', 'erro', 'barrado')),
  hash_args text not null,
  quando timestamptz not null default now()
);
create index registro_uso_por_pessoa on registro_uso (pessoa, quando desc);
create index registro_uso_por_data on registro_uso (quando);
