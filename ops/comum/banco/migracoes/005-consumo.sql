-- O diário do consumo de cada dia (ops/operacao/consumo.mjs): por pessoa e por sessão, só números.
-- O OpenClaw apaga e compacta transcrição; o que já foi contado fica aqui e só cresce no dia.
create table consumo_dia (
  dia text primary key,
  quando bigint not null,
  pessoas jsonb not null
);
