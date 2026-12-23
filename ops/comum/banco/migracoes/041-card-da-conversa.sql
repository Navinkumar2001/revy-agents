-- O chat do Desenvolvedor cria e acompanha cards (site/servidor/tarefas-do-chat.mjs). `origem`: a conversa do chat em que o card nasceu;
-- nula em todo card criado pela tela ou pelo Telegram, que segue sendo a própria conversa (`conversa`, com a sessão e a worktree).
-- Sem chave estrangeira: a conversa só vai ao banco no fim do turno, depois de o card existir.
-- `ordem`: o lugar do card na fila quando alguém o mudou; nula, vale o número dele, como sempre.
-- `exige_plano`: nulo no card que não veio do chat. No do chat, true enquanto o dono não aprovou o plano (o Dev não abre) e false depois
-- que ele aprovou ou escolheu o modo rápido na tela.
alter table esteira_cards add column origem uuid, add column ordem double precision, add column exige_plano boolean;
create index esteira_cards_da_origem on esteira_cards (origem) where origem is not null;

-- O que o chat propôs e só o dono confirma (ops/esteira/confirmacoes.mjs). `dados`: o texto exato que vai valer. `marca`: como o card
-- estava na hora; se mudou, a confirmação cai. Cada uma decide uma vez.
create table esteira_confirmacoes (
  id uuid primary key,
  pessoa text not null,
  agente text not null,
  -- Nula na conversa do Telegram.
  conversa uuid,
  acao text not null check (acao in ('aprovar', 'cancelar', 'responder', 'criar-repo', 'desfazer', 'mudar', 'retomar', 'criar', 'lembrar')),
  card bigint references esteira_cards (numero) on delete cascade,
  dados jsonb not null default '{}',
  marca text,
  criada timestamptz not null default now(),
  decidida timestamptz,
  resultado text check (resultado in ('sim', 'nao', 'caiu'))
);
create index esteira_confirmacoes_abertas on esteira_confirmacoes (pessoa, agente) where decidida is null;
