-- Pendência nova: o molde de prévia que o agente de Prospecção propõe (decidido no cartão do chat).
alter table prospeccao_pendencias drop constraint prospeccao_pendencias_tipo_check;
alter table prospeccao_pendencias add constraint prospeccao_pendencias_tipo_check
  check (tipo in ('nicho', 'texto', 'envio', 'pix', 'call', 'molde'));
