# ops/esteira

A esteira do agente **Desenvolvedor**: do pedido do dono até uma PR aberta. Um `claude` por etapa; o dono responde
as perguntas e decide o merge. Ligada por `modulos.desenvolvedor` em `config/cliente.json`. Vocabulário: `docs/glossario.md`.

## Entradas

- `esteira.mjs`: `criarEsteira(...)`, o orquestrador. `tique` despacha a fila em segundo plano (Dev, checagem, PR), vigia PRs
  fechadas e, nas abertas, o CI e os comentários (`vigiarPRs`); `recuperar` roda quando o painel sobe. O painel o chama a cada 60 s (`tiqueSeLigado`, `site/servidor/server.mjs`).
- `config.mjs`: `ETAPAS`, `ESTEIRA_PADRAO` (etapas ligadas e freios), `validarEsteira`, `modelosDaEsteira`/`escolhaDoCard` (modelo e esforço do card), as regras de repo
  (`repoValido`, `reposDoPedido`, `repoRecebePush`, `podeMandarNaMain`) e `ehOBrain`. Não há lista de repos: o `repos` antigo é ignorado.
- `comandos.mjs`: os comandos de checagem e preparo do card (`comandosDoCard`): os do projeto no brain, se houver; senão, detectados
  no repo (`detectarComandos`: package.json, Makefile). Repo sem teste roda sem checagem e o card ganha um aviso.
- `etapas.mjs`: ordem das etapas, skills de cada uma (`SKILLS_DA_ETAPA`) e quando uma etapa está pronta. Funções puras.
- `cards.mjs`: cards e diário de eventos no Postgres (`esteira_cards`, `esteira_eventos`). Toda função recebe o `banco` primeiro.
- `freios.mjs`: `avaliarVolta` decide se o card segue, passa ou trava (mesma falha, sem progresso, número de voltas).
- `checagem.mjs`: roda o comando de checagem do repo depois de cada volta do Dev, com teto de tempo.
- `pasta.mjs`: pasta de trabalho do card em `estado/esteira/<numero>/` (fora do git); spec e decisões vão para o workspace.
- `vigia.mjs`: leitura do GitHub com o gh do servidor (PR, runs, log, comentários); a única escrita é o rerun do CI.
- `vigia-regras.mjs`: quando repetir o CI ou devolver ao Dev, e quem escreveu cada comentário. Funções puras.
- `voz.mjs`: os textos que o servidor diz na conversa (`LINHAS`, `LI`) e as fases dele (`FASES`). Viram eventos `andamento` (`dizer`).
- `situacao.mjs`: o bloco "Situação agora" de todo pedido de etapa (onde roda, PR, estado do deploy). Dev aberto por mensagem do dono, sem conflito,
  recebe o pedido curto (`pedidoDoDono`, em `etapas.mjs`), sem `/implement`.
- `avisos.mjs`: uma linha no Telegram quando o card entra em `pr-pronta` ou `travou`.
- Rotas do painel: `site/servidor/esteira.mjs` (`/api/esteira/*`), só montam respostas; quem decide é `criarEsteira`.

## Invariantes

- O estado durável fica no banco (`cards.mjs`); em memória só os processos vivos, as perguntas esperando resposta e os relógios do vigia (`lidasPR`, `alcances`).
- Toda escrita no fim de uma rodada passa o `despacho` dela: se outra rodada já é dona do card, nada muda (ver o cabeçalho de `esteira.mjs`).
- A conta e o modelo do card são gravados na criação; o repo e o projeto, quando o card ganha o repo (no pedido ou na pergunta do repo). Nenhum muda depois.
- Push da branch do card: o `gh` do servidor tem `ADMIN`, `MAINTAIN` ou `WRITE` no repo e ele não está arquivado (`repoRecebePush`).
  `donosMain` e `orgsBarradas` (`config/cliente.json`) valem só para "Mandar na main".
- O `claude` roda pelo `ops/claude-code/` (assinatura, nunca chave de API). A esteira nunca faz merge. A PR pronta ainda volta ao Dev pelo vigia (CI vermelho, comentário); os freios só zeram na primeira PR e no Retomar.
- Comentário de terceiro na PR só entra num pedido de etapa depois do [Atender] do dono, que só vale com o card em `pr-pronta`. O vigia nunca comenta no GitHub.
- Pergunta sem resposta expira em 30 min (`PRAZO_DA_PERGUNTA`). Em segundo plano (Dev, QA, Review), ela vai ao Telegram na hora e, no prazo, a esteira
  segue com a opção recomendada, se cada pergunta tem exatamente uma (`recomendadas`); senão o card trava e o dono reabre a etapa com Retomar.
  A resposta do dono que chega depois da automática vira mensagem. O painel que reinicia no meio leva isso no pedido (`recadosDaPergunta`).
- Toda mensagem do dono vira evento `mensagem` com `id`; a fala que a responde grava `respondida` com os `ids`. `pendentes` é a diferença:
  vai no pedido do próximo processo, e o `atenderParados` (a cada tique) reabre o card pronto ou concluído que parou com uma delas, no máximo
  duas vezes por mensagem. Evento antigo, sem `id`, nunca reabre card. Toda entrega passa por `oferecer`, que não repete mensagem no mesmo processo.
- Mensagem para card `cancelado`, ou concluído e já limpo, é recusada (409). Com a pergunta do repo aberta, a mensagem é a resposta dela; o repo
  vale por `dono/nome`, link ou só o nome (achado em `reposUsados` e `ciclo.reposRecentes`).
- Resposta do dono grava a pergunta e a resposta como falas da conversa (`responder`): a tela mostra a pergunta só enquanto ela está aberta.
- Anexo do dono é copiado para `anexos/` na pasta do card e listado no pedido de toda etapa (`anexosDoCard`).
- Etapas e freios são config, não código: mudar o padrão em `config.mjs` e em `config.test.mjs` juntos.

## Testar

Um arquivo por vez: `node --test ops/esteira/freios.test.mjs`. `cards`, `pasta` e `esteira` usam Postgres e pulam sem
`BRAIN_DB_URL_TESTE` (`ops/testes/banco-teste.mjs`). Regras gerais: `AGENTS.md` da raiz.
