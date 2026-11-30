-- O histórico copiado deixa de ser só do WhatsApp: a cópia agora vem do Telegram.
-- A tabela muda de nome (o ponto `ate` de cada pessoa segue valendo) e as conversas já copiadas passam a canal
-- 'telegram'. O check da 001 só aceitava 'painel' e 'whatsapp', então ele cai antes do update e volta com os canais de agora.
alter table whatsapp_copiado rename to historico_copiado;
alter table conversas drop constraint if exists conversas_canal_check;
update conversas set canal = 'telegram' where canal = 'whatsapp';
alter table conversas add constraint conversas_canal_check check (canal in ('painel', 'telegram'));
