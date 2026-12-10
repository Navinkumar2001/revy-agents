-- O agente dono da conversa do painel (conversa por agente): null é a Revy, e as conversas antigas ficam assim.
alter table conversas add column agente text;
create index conversas_do_agente on conversas (pessoa, agente, atualizada desc) where not oculta;
