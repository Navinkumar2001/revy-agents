-- Uma skill ajustada na mesma conversa troca a proposta anterior: ela sai da fila como "substituida",
-- sem contar como recusa.
alter table propostas drop constraint propostas_estado_check;
alter table propostas add constraint propostas_estado_check check (estado in ('pendente', 'aprovada', 'recusada', 'expirada', 'substituida'));
