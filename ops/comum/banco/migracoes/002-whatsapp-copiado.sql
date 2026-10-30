-- Até onde o timer já copiou as conversas do WhatsApp de cada pessoa (created_at do OpenClaw, em ms).
-- O OpenClaw compacta e apaga transcrição: o timer copia cedo e não volta atrás desse ponto.
create table whatsapp_copiado (
  pessoa text primary key,
  ate bigint not null default 0
);
