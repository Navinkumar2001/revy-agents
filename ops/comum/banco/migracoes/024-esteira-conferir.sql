-- Estado novo `conferir`: o card entrou na main, mas falta conferir no ar um critério que o QA deixou pendente.
alter table esteira_cards drop constraint if exists esteira_cards_estado_check;
alter table esteira_cards add constraint esteira_cards_estado_check
  check (estado in ('grill', 'spec-para-aprovar', 'na-fila', 'fazendo', 'travou', 'pr-pronta', 'conferir', 'feito', 'cancelado'));
