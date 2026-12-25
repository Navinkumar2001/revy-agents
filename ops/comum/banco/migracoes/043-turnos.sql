-- Uma linha por resposta de agente, nos dois motores, para a tela Monitor. Só números, nomes e, na falha, o motivo:
-- texto de conversa, comando e conteúdo de arquivo nunca entram aqui.
create table turnos (
  id bigserial primary key,
  quando timestamptz not null,
  pessoa text not null,
  agente text not null default 'revy',
  canal text not null check (canal in ('painel', 'telegram', 'whatsapp', 'rotina', 'agente', 'fabrica', 'sistema')),
  motor text not null check (motor in ('openclaw', 'claude-code')),
  modelo text,
  -- O nome do arquivo de passos (ops/agente/passos.mjs): é por ele que a tela mostra o passo a passo.
  sessao text not null,
  conversa uuid,
  rotina text,
  card bigint,
  etapa text,
  duracao_ms integer check (duracao_ms >= 0),
  primeira_ms integer check (primeira_ms >= 0),
  entrada bigint,
  saida bigint,
  cache_lido bigint,
  cache_escrito bigint,
  -- Nulo quando não há preço por resposta (assinatura do Claude).
  custo numeric(12, 6),
  -- [{ "nome": "Lendo arquivos", "n": 3, "erros": 1, "ms": 420 }], só rótulos da lista fechada de ops/agente/passos.mjs.
  ferramentas jsonb not null default '[]',
  resultado text not null check (resultado in ('ok', 'falhou', 'parado')),
  motivo text check (motivo in ('limite', 'login', 'modelo', 'tempo', 'conexao', 'teto', 'outro')),
  -- A frase curta da falha, a mesma que a pessoa viu, já sem segredo (limparFrase). Só quando falhou.
  erro text check (length(erro) <= 200),
  unique (sessao, quando)
);
create index turnos_por_data on turnos (quando);
create index turnos_por_agente on turnos (agente, quando);
