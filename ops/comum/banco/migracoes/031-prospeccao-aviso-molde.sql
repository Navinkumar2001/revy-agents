-- Aviso do agente inteiro: o molde de prévia de um nicho não passou na conferência.
alter table prospeccao_avisos drop constraint prospeccao_avisos_tipo_check;
alter table prospeccao_avisos add constraint prospeccao_avisos_tipo_check
  check (tipo in ('respondeu', 'esperando', 'desistiu', 'sem-print', 'sem-link', 'desconectado', 'nao-enviado', 'respostas-paradas', 'respostas-sem-modelo', 'molde-ruim'));
