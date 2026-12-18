-- Avisos que saíram pelo push (ops/operacao/push.mjs), para o app de desktop buscar: o Electron não recebe
-- Web Push. Ficam 7 dias; o app pede só os mais novos que o último que já mostrou.
create table push_avisos (
  id bigserial primary key,
  pessoa text not null,
  aviso jsonb not null,
  quando bigint not null
);
create index push_avisos_da_pessoa on push_avisos (pessoa, id);
