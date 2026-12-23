-- O chat do Desenvolvedor cria e acompanha cards (ops/esteira/tarefas.mjs). `origem`: a conversa do chat em que o card nasceu;
-- nula em todo card criado pela tela ou pelo Telegram, que segue sendo a própria conversa (`conversa`, com a sessão e a worktree).
-- Sem chave estrangeira: a conversa só vai ao banco no fim do turno, depois de o card existir.
-- `ordem`: o lugar do card na fila quando alguém o mudou; nula, vale o número dele, como sempre.
alter table esteira_cards add column origem uuid, add column ordem double precision;
create index esteira_cards_da_origem on esteira_cards (origem) where origem is not null;
