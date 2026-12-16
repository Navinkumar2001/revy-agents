-- O que o dono tirou do sino. Só esconde: o item segue decidível na conversa do agente ou em "Esperando você".
-- `versao` é a marca do item na hora de dispensar; se o item muda (review nova, proposta trocada), a marca
-- muda e ele volta ao sino.
create table sino_dispensados (
  pessoa text not null,
  chave text not null,
  versao text not null,
  dispensado timestamptz not null default now(),
  primary key (pessoa, chave)
);
