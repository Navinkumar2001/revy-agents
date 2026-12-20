-- Renomear conversa (agentes iguais, entrega 1): o título que o dono deu fica, e o salvar do painel não o troca de volta pelo
-- começo da primeira pergunta.
alter table conversas add column if not exists titulo_proprio boolean not null default false;
