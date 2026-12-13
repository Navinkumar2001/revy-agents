-- O nível do card: quanta conferência ele passa. Nulo até o Grill fechar (ou o dono escolher); nulo vale `normal`.
-- `nivel_minimo`: a trava do servidor. Abaixo dele ninguém baixa o card, e ele nunca volta a nulo.
alter table esteira_cards
  add column nivel text check (nivel in ('rapida', 'normal', 'cuidadosa')),
  add column nivel_minimo text check (nivel_minimo in ('normal', 'cuidadosa'));
