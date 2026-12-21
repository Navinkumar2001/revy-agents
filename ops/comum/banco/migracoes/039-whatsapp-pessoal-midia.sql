-- WhatsApp pessoal: a chave para baixar o áudio depois (endereço, chave de cifra, hashes, duração, tamanho, formato).
-- Nunca o arquivo. Some com a linha (apagada ou 90 dias); editar zera.
alter table whatsapp_pessoal_mensagens add column if not exists midia jsonb;
