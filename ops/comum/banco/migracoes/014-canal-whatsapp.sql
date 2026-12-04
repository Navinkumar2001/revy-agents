-- O histórico copiado volta a aceitar conversas do WhatsApp (canal da peça 3), ao lado do painel e do Telegram.
alter table conversas drop constraint if exists conversas_canal_check;
alter table conversas add constraint conversas_canal_check check (canal in ('painel', 'telegram', 'whatsapp'));
