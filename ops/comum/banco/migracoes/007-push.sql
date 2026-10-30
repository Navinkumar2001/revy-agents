-- Push do painel (ops/operacao/push.mjs): uma inscrição por aparelho e navegador, de uma pessoa.
create table push_inscricoes (
  endpoint text primary key,
  pessoa text not null,
  chaves jsonb not null,
  criada timestamptz not null default now()
);
create index push_da_pessoa on push_inscricoes (pessoa);

-- Último ping de uma aba aberta da pessoa, em ms. Aba aberta: o painel avisa sozinho e o push não sai.
create table presenca (
  pessoa text primary key,
  visto bigint not null
);
