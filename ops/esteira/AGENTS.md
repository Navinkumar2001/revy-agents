# ops/esteira

A esteira do agente **Desenvolvedor**: do pedido do dono até uma PR aberta. Um `claude` por etapa; o dono responde
as perguntas e decide o merge. Ligada por `modulos.desenvolvedor` em `config/cliente.json`. Vocabulário: `docs/glossario.md`.

## Entradas

- `esteira.mjs`: `criarEsteira(...)`, o orquestrador. `tique` despacha a fila em segundo plano (Dev, checagem, PR), vigia PRs
  fechadas e, nas abertas, o CI e os comentários (`vigiarPRs`); `recuperar` roda quando o painel sobe. O painel o chama a cada 60 s (`tiqueSeLigado`, `site/servidor/server.mjs`).
- `config.mjs`: `ETAPAS`, `ESTEIRA_PADRAO` (etapas ligadas e freios), `validarEsteira`, `modelosDaEsteira`/`escolhaDoCard` (modelo e esforço do card), as regras de repo
  (`repoValido`, `reposDoPedido`, `repoRecebePush`, `podeMandarNaMain`) e `ehOBrain`. Não há lista de repos: o `repos` antigo é ignorado.
- `comandos.mjs`: os comandos de checagem e preparo do card (`comandosDoCard`): os do projeto no brain, se houver; senão, detectados
  no repo (`detectarComandos`: comando do spec, linguagens, Makefile da raiz, teste em shell, pytest solto). Repo sem teste roda sem checagem
  e o card ganha um aviso. Os testes ligados rodam `ESTEIRA_TESTES_JUNTOS` arquivos por vez (`testesJuntos`, padrão 2).
- `linguagens.mjs`: acha as unidades de teste do repo (JavaScript, Python, Go, Rust, PHP, Ruby, Java, .NET, Elixir, Deno), uma por pasta com
  manifesto. Script da linguagem vence o Makefile, que vence a convenção. Com mais de uma unidade, só rodam as que o diff toca. O CI do repo
  só escolhe entre comandos daqui: nada escrito nele vira comando, e caminho com caractere de shell fica de fora.
- `ferramentas.mjs`: o ambiente que prende a instalação na worktree (`ISOLAMENTO`), a versão que não serve (`naoServeAqui`), a linha de falha
  das outras linguagens (`falhaDaLinha`) e os textos do que não rodou (`fraseDoAviso` ao dono, `linhasDosTestes` na PR).
- `repo-novo.mjs`: projeto do zero. A pergunta do repo ganha a opção "Criar o repo privado dono/nome"; nome digitado ou já usado vira outra pergunta.
- `etapas.mjs`: ordem das etapas (`seguinte`), skills de cada uma (`SKILLS_DA_ETAPA`, `skillsDaEtapa` pelo nível), o pedido
  (`pedidoDaEtapa`), a rodada anterior de cada conferência (`rodadaAnterior`) e quando uma etapa está pronta. Funções puras.
  `lerQa` e `lerReview` aceitam deslize de formato: print com `*` casa com os de `prints/`, citado que não existe é ignorado;
  linha do Review ou da Segurança fora do formato vira achado (bloqueante se diz blocking), sem marcador continua o anterior.
- `conferencia.mjs`: `oQueFalta` diz, pelos eventos e pelo diff desde cada fecho, quais conferências (Review, Segurança, QA) ainda precisam
  rodar antes da PR deste commit; `alcanca` diz se um diff atinge o que uma conferência olhou. Na dúvida, repete.
- `recursos.mjs`: a memória livre agora (`medirRecursos`: MemAvailable e cgroup no Linux, vm_stat no macOS) e se cabem mais processos (`cabeMais`); com `{ cpu: true }`,
  também os processadores e o uso da CPU.
- `lugar.mjs`: quantos cards andam juntos em segundo plano (`tetoDeCards`, `cabeOutroCard`) e quais mexem nos mesmos arquivos (`arquivosDoPlano`,
  `arquivoEmComum`). Funções puras.
- `nivel.mjs`: o nível do card (`rapida`, `normal`, `cuidadosa`; sem nível vale `normal`), `enxuto` (sem Produto nem Design),
  `sensiveis` (os caminhos que obrigam `cuidadosa`, mais os prefixos de `esteira.sensivel` em `config/cliente.json`) e `podeTrocarNivel`. Funções puras.
- `progresso.mjs`: o que o quadro e o chat mostram: `progressoDoCard` (`pct`, `corrigindo`, `frase`), `modoDoCard` (nível e motivo) e
  `contagemDosCards`. `caminhoDoCard` tira as etapas do card do `seguinte`, em grupos (duas juntas são um grupo). Funções puras.
- `tempo.mjs`: a faixa do que falta (`tempoDoCard`), o que um card terminado ensina (`perfilDoCard`) e os pesos da barra (`pesosDe`).
  `medir-tempo.mjs` compara previsto e real no banco (só lê): `BRAIN_WORKSPACE=<workspace> node ops/esteira/medir-tempo.mjs`.
- `relato.mjs`: o que o chat conta de uma tarefa (`relatoDoCard`, no `tarefa_ver`): a situação e há quanto tempo, o trabalho de cada etapa, as devoluções e o modo. Função pura.
- `cards.mjs`: cards e diário de eventos no Postgres (`esteira_cards`, `esteira_eventos`). Toda função recebe o `banco` primeiro.
- `freios.mjs`: `avaliarVolta` decide se o card segue, passa ou trava (mesma falha, sem progresso, número de voltas).
- `checagem.mjs`: roda o comando de checagem do repo depois de cada volta do Dev, com teto de tempo. O ambiente é uma lista fechada; do `.env` só entra
  `BRAIN_DB_URL_TESTE` (`bancoDaChecagem`), se o código do card fala dela, no comando dos testes e nunca no preparo; a rodada na branch padrão recebe o mesmo. Os testes pulados são contados (`pulados`): não provam nada.
- `pasta.mjs`: pasta de trabalho do card em `estado/esteira/<numero>/` (fora do git); spec e decisões vão para o workspace, com a linha de cada pasta no `_indice.md` no mesmo commit.
- `vigia.mjs`: leitura do GitHub com o gh do servidor (PR, runs, log, comentários); a única escrita é o rerun do CI.
- `vigia-regras.mjs`: quando repetir o CI ou devolver ao Dev, e quem escreveu cada comentário. Funções puras.
- `ver-tela.mjs`: a tela do card como ela aparece: `CSP_DA_TELA` (a do painel e a da foto), as fontes do motor (`comFontes`, `fonte:<nome>` de
  `vendor/esteira/fontes`; `copiarFontes` as deixa em `fontes/` na pasta do card para o Dev), os nomes do `<meta name="telas">` e `verTela`, que
  fotografa o `design.html` em `telas/` (1280x800 e 390x844) num Chromium filho (`ver-tela-processo.mjs`). Sem Chromium ou estourado o tempo, devolve o motivo.
- `voz.mjs`: os textos que o servidor diz na conversa (`LINHAS`, `LI`) e as fases dele (`FASES`). Viram eventos `andamento` (`dizer`).
- `situacao.mjs`: o bloco "Situação agora" de todo pedido de etapa (onde roda, PR, estado do deploy). Dev aberto por mensagem do dono, sem conflito,
  recebe o pedido curto (`pedidoDoDono`, em `etapas.mjs`), sem `/implement`.
- `avisos.mjs`: uma linha no Telegram quando o card entra em `pr-pronta` ou `travou`, a pergunta, o plano e a resposta. Com `avisarAgente`
  (o painel passa o de `ops/operacao/aviso-de-agente.mjs`), o mesmo evento vai também ao push e ao sino do dono, depois do Telegram e sem mudar
  o que ele devolve. `dizer` só vai além do Telegram com `{ evento }` (`conferir`, `no-ar`, `deploy-falhou`).
- `tarefas-tools.mjs`: o chat como orquestrador (`esteira.chat: true` na ficha do agente; desligado, tudo como antes). As ferramentas `tarefa_*`
  (`TOOLS_DE_TAREFA`), a regra do chat (`REGRA_DO_CHAT`) e quando ele vale (`chatLigado`). Quem executa é `site/servidor/tarefas-do-chat.mjs`,
  pelas mesmas funções da tela; o `brain-mcp.mjs` só leva o pedido ao painel (`ROTA_TAREFAS`).
- `confirmacoes.mjs`: o que o chat propõe e só o dono confirma (tabela `esteira_confirmacoes`): grava, mostra (`abertas`), confere se ainda vale
  e cumpre pelas rotas da tela (`decidir`). A tela confirma em `POST /api/esteira/confirmacao { id, sim, conversa }`
  (a conversa aberta tem de ser a da confirmação); o Telegram, no botão (`lerCodigo`).
- `plano.mjs`: a lista única do que é o plano na pasta do card (`ARQUIVOS_DO_PLANO` e `anexos/`). O pedido da etapa tira dela os caminhos, e a
  confirmação marca os mesmos arquivos.
- `plano-do-dono.mjs`: o que o dono aprova, inteiro (`planoDoDono`): título, pedido com a origem, arquivos, anexos, instruções do projeto, o que ele
  disse e o que voltou. `ONDE_FICA` diz, de cada campo que o pedido do Dev e das etapas seguintes lê, onde o dono o vê; `versaoVista` é a última
  versão que o popup mostrou à pessoa (evento `plano-visto`). O Aprovar guarda o texto das instruções do projeto no evento `aprovado`: no card do
  chat, o Dev, quem confere e a checagem leem essa cópia (`instrucoesDaEtapa`), e o que mudar depois só vale para a próxima tarefa.
- `fala-do-dono.mjs`: o atalho, quando a mensagem inteira do dono é uma ordem curta (`ordemCurta`). Função pura.
- `conversa-do-chat.mjs`: o que a conversa mostra de cada card: papel (`papeisDe`), ação aberta (`acaoDe`), desde quando (`desdeQuando`, que a
  troca de etapa não muda) e avisos (`avisosDoCard`). Funções puras.
- `abrir-app.mjs`: o botão "Abrir o app" do card que entrou na main (`criarAbridor`). Um checkout por repo em `estado/apps/<dono>__<nome>/codigo`,
  na ponta da branch padrão; `preparo` quando o commit mudou, `comando` numa porta livre em 127.0.0.1. Pede memória a `recursos.mjs`.
- `app-receita.mjs`: a receita (`app.json`), do QA (`pedirReceita`) ao arquivo por repo (`guardarReceita`, no merge). `validarReceita` é a
  fronteira: o arquivo veio de um agente. Sem receita, `detectarReceita` só reconhece `index.html` e o `dev`/`start` do package.json;
  o `index.html` sai por `servir-pasta.mjs`.
- Quem leva o navegador até o app é `site/servidor/porta-dos-apps.mjs`; as rotas são `site/servidor/apps-da-esteira.mjs` (`/api/esteira/app/*`).
- Rotas do painel: `site/servidor/esteira.mjs` (`/api/esteira/*`), só montam respostas; quem decide é `criarEsteira`.

## Invariantes

- Card criado pelo chat guarda a conversa de onde veio em `origem`; a `conversa` do card continua sendo a dele (sessão e worktree próprias).
  Ela não é um item da lista de conversas, e o aviso da tarefa abre o chat com o popup (`caminho.mjs`). Chat apagado: ela volta à lista e o aviso
  abre o quadro.
  A ordem da fila é `coalesce(ordem, numero)`.
- No chat, a ferramenta propõe, o servidor pergunta e só o dono confirma. Aprovar plano, cancelar, responder dúvida (criar repo e desfazer inclusive),
  pedir mudança, guardar preferência e retomar o que o dono parou viram uma confirmação gravada. A tela mostra a linha gravada, nunca o texto do
  modelo. Ela vale uma vez, por 24 h, e cai se o plano, a dúvida ou o card mudar (a de aprovar fica se só o texto do plano mudar: quem recusa a versão velha é a rota). Um "sim" escrito não confirma nada. Ação nova com efeito entra
  por `pedirConfirmacao`; não conserte com lista de palavras. O texto que a tela não mostra (tags, zero width, bidi, controle) é recusado no
  `propor` e no `nascer` (`ops/comum/invisivel.mjs`): campo novo em `dados` já passa por lá. O cartão diz também o que o texto não diz
  (`vale`, `parte`, `retoma`).
- O atalho por texto pede tudo junto: a mensagem inteira é a ordem, com o número da tarefa, nenhum outro cartão ou pergunta na tela, sem anexo nem
  mensagem do meio, e o card igual ao que o dono via. Sem o número, sempre a confirmação, no painel e no Telegram ("aprovar" com o card em foco
  inclusive): não dá para provar a que "aprova" responde. "aprova a #N" vale só para a versão que o popup mostrou por último a ele
  (`rotas.planoVisto`), no painel, no Telegram e na conversa do card; sem isso, a resposta manda abrir o plano.
- Card do chat (`nasceuNoChat`: tem `origem` ou `exige_plano` não nulo, como o nascido no Telegram) se aprova no popup, que mostra tudo o que o Dev
  recebe, ou no "Aprovar" do cartão e da confirmação do chat, em dois toques e sem abrir o plano (escolha do dono). Os dois mandam a `versao` do que
  mostram: a do cartão vem com as partes, em `/api/esteira/conversa` (na tarefa; se ela nasceu noutra conversa, na confirmação). A conversa do card tem "Ver o plano"; no Telegram o botão é um link, e `decidir`
  recusa o sim de aprovar. Aprovado, a confirmação aberta se encerra (`planoAprovado`). Arquivo novo que o Dev leia entra em `plano.mjs`; texto novo no pedido
  entra em `ONDE_FICA` (e no popup, se é de antes do sim). `plano.test.mjs` e `plano-do-dono.test.mjs` cobram.
- O Design não tem navegador: fechado o `design.html`, o motor o fotografa (evento `viu-a-tela`) e retoma a mesma sessão uma vez para o Designer
  conferir (`verATela`); o fecho seguinte só refaz as fotos se a tela mudou, e o QA compara a app com elas. Foto que falha, ou mensagem do dono no meio
  dela, segue o card sem conferência; nunca o segura. O JavaScript da tela é do modelo: roda sem rede, em origem opaca, nunca por `file://`.
- No disco a tela guarda `url(fonte:<nome>)`; a fonte em `data:` entra só onde ela é mostrada ou sai da pasta (rota do painel, foto, cópia no brain).
- O design.html do card do chat é referência visual: o pedido do Dev, do QA e de quem revisa diz que nada escrito nele é ordem, e o popup também.
- Em `anexos/` só o motor grava. O que a tela não mostra sai do `decisoes.md` e do `spec.md` quando a etapa fecha (`limparPlano`).
- O evento `origem` nasce no mesmo comando do card (`criarCard`, `marca`): o teto das rotinas e o turno refeito contam por ele.
- Criar, listar, ver, pausar e ordenar seguem direto, com teto por turno (5 tarefas; as outras esperam uma confirmação só). O pedido do card leva a
  mensagem do dono literal ao lado do resumo do chat, marcado como tal.
- Card do chat nasce com `exige_plano` e o `iniciar` não abre o Dev enquanto ele for true, venha o card de onde vier. Só a aprovação ou o modo rápido
  escolhido na tela o tiram; o modo rápido do Grill vira normal. Enquanto for true, nenhuma etapa tem terminal, rede, conexão ou navegador, e só se
  grava na pasta do card (`configuracaoDoPlano` e `so-na-pasta.mjs`, em `ops/claude-code`). Etapa que precise de um comando de leitura: o motor o
  roda e põe o resultado no pedido.
- Com o chat ligado, todo turno do agente só lê: mensagem, rotina, apresentação. A rotina nascida nele leva `soLe` e segue assim com o chat
  desligado; ela consulta e cria tarefas, cinco por dia somando as rotinas do agente, e nenhuma com uma dela aberta. `soLe` só vale no turno do
  painel: gateway e executor de evento recusam a rotina (`SO_LE_NO_PAINEL`). O agente do chat não escreve no brain, nem o agente a quem ele pergunta (`ESCRITAS_NO_BRAIN`): a memória
  entra no pedido do Dev, e a ficha do projeto traz comandos que a esteira roda.
- O token do chat é de um turno e morre com ele. No gateway, a chave da conversa vem do gancho do plugin, por cima do modelo.
- Aviso na conversa sai dos eventos já gravados, com id do fato: não acorda modelo nem se repete no reinício. Volta da revisão ao Dev não é aviso.
- O estado durável fica no banco (`cards.mjs`); em memória só os processos vivos, as perguntas esperando resposta e os relógios do vigia (`lidasPR`, `alcances`).
- O Dev que fechou deixa o evento `dev-fechou` depois do commit. Reinício do painel dali até a checagem gravar segue da checagem (`devFechado`,
  `depoisDoCommit`), sem abrir o Dev. Parar, travar ou uma volta nova apagam esse atalho.
- Entrega nova em que o Dev encerra sem mudar o código volta a ele uma vez, na mesma sessão (`semTrabalho`); encerrando de novo sem mudar, vale como feita.
- Os testes de `esteira.mjs` ficam em `esteira-<tema>.test.mjs`, um arquivo por tema para rodarem lado a lado; o começo do nome é o que faz a checagem
  achá-los. O que mais de um usa fica em `ops/testes/esteira-inteira.mjs`.
- Achado pequeno que sobra na PR pronta (`sobrasDaPR`: os não bloqueantes do commit da PR, gravado no evento `pr`, menos os descartados)
  pergunta ao dono: mandar assim (a ida para a main de sempre) ou arrumar antes (`arrumarSobras`, `POST /api/esteira/arrumar { numero, commit }`).
  Arrumar é a volta das sobras (`soLeves`): só sai de `pr-pronta` no commit que ele viu (409 se não), uma vez, não conta nos freios e atualiza a
  mesma PR. O que sobrar depois pergunta de novo; não há laço sozinho. O texto de achado da Segurança não vai para a PR.
- O card que a fila segura diz por quê no `motivo` (`ESPERA` e `motivoDaEspera`, `lugar.mjs`); motivo novo de espera entra lá, com a frase em inglês.
- Commit, checagem, PR e ida para a main (`naFase`) seguram o deploy com `cede`: o que já espera há 2 h passa (`TETO_ESPERA_CARD_MS`, `deploy.mjs`).
- Card em `fazendo` ou `grill` sem ninguém neste processo (nem rodada, fase, ida para a main, resposta, nem espera da vaga) por dois tiques
  e 30 s volta pelo caminho do `recuperar` (`recuperarPerdidos`). Coisa nova que segure um card em memória entra no `semDono`, senão o
  tique abre um segundo processo nele.
- Sem scope do systemd, o `claude` e a checagem sobrevivem ao painel que cai: o pid fica na coluna `pid` e a volta (`matarOrfaoDoCard`) só
  mata o que prova ser do card pela linha de comando. Na revisão são dois: os pids ficam nos eventos `processo`. No Windows, os processos que o cmd.exe da checagem abriu ficam de fora.
- Cada teste roda uma vez por volta: o Dev roda só os do que mudou, a checagem roda os ligados, e o QA recebe no pedido o que ela já provou neste commit
  (`passouNaChecagem`). Regra nova de teste no pedido de uma etapa não pode mandar repetir isso.
- A checagem e o portão do brain (`portaoPadrao`) rodam num scope `brain-claude-checagem-*`, com o teto do `claude` (`comandoNoEscopo`,
  `ops/claude-code/escopos.mjs`). Falta de memória volta como `semMemoria`: o card trava com a frase, não volta ao Dev nem se compara com a main.
- Login do Claude vencido (`semLogin` no resultado ou no erro do `rodarEtapa`): só o primeiro card trava; os outros da conta esperam em
  `na-fila` com o motivo (`esperaOLogin`), até uma etapa passar nela, o Retomar do dono ou o login voltar.
- Segundo plano (`despacharFila`): o primeiro card da fila parte como sempre; outro só com folga agora (memória, CPU, uma vaga de `claude` para o chat)
  e dentro do teto: 1 com 8 GB, 2 com 16 GB, até `freios.processos` com 32 GB. Sem medida, 1. A revisão com os dois lados juntos conta dois processos.
  A etapa com o dono não disputa essas vagas.
- A ordem é a do número do card, ou a que o dono escolheu (`reordenar`). Quem espera folga não é ultrapassado (`cheio`); quem espera um card que mexe no mesmo arquivo do mesmo repo fica em
  `na-fila` com o motivo de `motivoDaEspera`, e quem mexe no arquivo dele espera atrás (`parados`). Entre a última conferência e a reserva não há await.
- Ordem: Dev, checagem, revisão (Review e Segurança juntas), QA, PR. A revisão é uma rodada só (`iniciarRevisao`): um `despacho`, uma entrada em
  `vivas` (o segundo lado em `entrada.par`), um Parar para os dois. Sem vaga, processo ou memória para dois (`cabemDois`), um roda depois do outro.
- Cada lado grava o resultado assim que fecha (evento `review`/`seguranca`, ou `reprovou`), com o `commit` que olhou. Queda, limite, Parar ou
  reinício no meio de um não perde o do outro: a volta roda só o que falta, na sessão gravada no evento `etapa` (ou `sessao`). A `volta` ao Dev
  só sai com os dois fechados, com os achados de todos (`conferentes`), e conta uma vez nos freios. Fecho se lê por `ehFecho`, nunca pelo tipo do evento.
- Review e Segurança só leem, e quem garante é o processo: `TOOLS_CONFERENCIA` (sem Bash, Edit nem Write), `configuracaoDaConferencia` (deny, com `mcp__*`: plugin da conta registra tool apesar do `--strict-mcp-config`) e
  nenhum MCP. O diff vai pronto num arquivo da pasta do card (`ciclo.diffDoCard`) e o relatório é a última fala, que o servidor grava.
- A Segurança roda sempre na `cuidadosa` (mesmo desligada), na `normal` se ligada, nunca na `rapida` (`precisa`). Achado dela não vai para o corpo da PR.
- A PR só abre com o commit que as conferências viram (`entregarCard` com `cabeca`); na `cuidadosa`, todas viram esse commit.
- Com o card indo para a main (`mandando`), nenhum vigia mexe nele. PR fechada sem merge só cancela o card se o código não estiver na branch
  padrão (`ciclo.entrouNaPadrao`): o painel pode ter caído entre o push e a gravação.
- Toda escrita no fim de uma rodada passa o `despacho` dela: se outra rodada já é dona do card, nada muda (ver o cabeçalho de `esteira.mjs`).
- A conta e o modelo do card são gravados na criação; o repo e o projeto, quando o card ganha o repo (no pedido ou na pergunta do repo). Nenhum muda depois.
- Push da branch do card: o `gh` do servidor tem `ADMIN`, `MAINTAIN` ou `WRITE` no repo e ele não está arquivado (`repoRecebePush`).
  `donosMain` e `orgsBarradas` (`config/cliente.json`) valem só para "Mandar na main".
- Todo repo de card roda os próprios scripts e o `.claude/` dele (hooks, permissões, skills), de qualquer conta (decisão do dono, 24 dez 2026): só entra em card
  o repo em que o `gh` do servidor escreve (`conferirRepo`). Card antes do plano aprovado (`soNaPasta`) segue sem as settings do repo.
- O `claude` roda pelo `ops/claude-code/` (assinatura, nunca chave de API). A esteira nunca faz merge. A PR pronta ainda volta ao Dev pelo vigia (CI vermelho, comentário); os freios só zeram na primeira PR e no Retomar.
- Comentário de terceiro na PR só entra num pedido de etapa depois do [Atender] do dono, que só vale com o card em `pr-pronta`. O vigia nunca comenta no GitHub.
- Pergunta sem resposta expira em 30 min (`PRAZO_DA_PERGUNTA`). Em segundo plano (Dev, QA), ela vai ao Telegram na hora e, no prazo, a esteira
  segue com a opção recomendada, se cada pergunta tem exatamente uma (`recomendadas`); senão o card trava e o dono reabre a etapa com Retomar.
  A resposta do dono que chega depois da automática vira mensagem. O painel que reinicia no meio leva isso no pedido (`recadosDaPergunta`).
- Toda mensagem do dono vira evento `mensagem` com `id`; a fala que a responde grava `respondida` com os `ids`. `pendentes` é a diferença:
  vai no pedido do próximo processo, e o `atenderParados` (a cada tique) reabre o card pronto ou concluído que parou com uma delas, no máximo
  duas vezes por mensagem. Evento antigo, sem `id`, nunca reabre card. Toda entrega passa por `oferecer`, que não repete mensagem no mesmo processo.
- Mensagem para card `cancelado`, ou concluído e já limpo, é recusada (409). Com a pergunta do repo aberta, a mensagem é a resposta dela; o repo
  vale por `dono/nome`, link ou só o nome (achado em `reposUsados` e `ciclo.reposRecentes`).
- Repo no GitHub só nasce pela opção que mostra o nome inteiro (ou por um "sim" quando ela é a única da pergunta), sempre privado e na conta
  daquele nome. O evento `repo-criado` evita criar de novo se a resposta caiu no meio. Nada aqui apaga repo nem o torna público.
- Ferramenta que falta, ou versão que não serve, nunca é falha de teste nem volta ao Dev: o evento `checagem` leva `semFerramenta` ou `avisos`,
  o dono vê a frase no card e a PR a repete em Checks. O Review, a Segurança e o QA também a recebem (`naoRodou`), para não a tomarem por teste verde. O mesmo vale para submódulo e LFS que não vieram (`faltas`, no estado do ciclo).
- Resposta do dono grava a pergunta e a resposta como falas da conversa (`responder`): a tela mostra a pergunta só enquanto ela está aberta.
- O dono muda o escopo depois do plano: a fala posterior vence o critério antigo do spec. O Dev é mandado atualizar o `spec.md` e o
  `decisoes.md` antes de implementar; o Dev e as conferências recebem as falas do dono desde o último `concluida` do Grill, Produto ou
  Design (`falasDoDono`). Se o QA ainda pede para desfazer (`pedeDesfazer`) e há fala dele, o card trava com a pergunta `desfazer-<uuid>`
  ("Manter o que fiz" / "Desfazer", `decidirDesfazer`) em vez de voltar ao Dev em silêncio; Retomar sem responder leva a volta do QA.
- Anexo do dono é copiado para `anexos/` na pasta do card e listado no pedido de toda etapa (`anexosDoCard`).
- Etapas e freios são config, não código: mudar o padrão em `config.mjs` e em `config.test.mjs` juntos.
- O nível muda o caminho (`seguinte`) e o pedido (`pedidoDaEtapa`), nunca a checagem do servidor nem o toque do dono na main.
  O Grill escolhe; o dono troca até a primeira PR (`trocarNivel`, `POST /api/esteira/nivel`), valendo da próxima etapa. Toda volta
  do Dev olha os arquivos mudados desde a branch padrão (`conferirSensiveis`): sensível sobe para `cuidadosa` e grava `nivel_minimo`,
  abaixo do qual ninguém baixa; sem a lista (git falhou), `rapida` vira `normal`. Escrita de nível passa por `sobreONivel`.
- Cada processo `claude` com tokens informados grava o evento `gasto` (`etapa`, `ms`, `entrada`, `cacheLido`, `cacheEscrito`,
  `saida`, de `modelUsage`), inclusive o que falha. A resposta do card soma em `gasto` e dá o `ms` de cada etapa.
- A barra conta trabalho feito, nunca o relógio, e não diminui: é o maior valor que os eventos já deram, cada um com o nível e o total
  de partes da hora (evento `entregas` com `total`), e os pesos saem só dos cards terminados antes de o card nascer. 100 é só da PR pronta
  em diante. O evento `etapa` leva `ligadas` (as etapas do agente naquele começo): o que muda no Configurar no meio do card só
  entra na barra na etapa seguinte. Por isso `progressoDoCard` não recebe o Configurar de agora.
- Com pouca memória, a primeira da revisão leva `depois` no evento `etapa` (quem espera ela acabar): a frase diz só a que roda e o tempo
  soma as duas. Juntas, conta a mais longa. `emAndamento` usa o resultado e o `despacho`, não a etapa gravada no card.
- O tempo soma `gasto` e a checagem do Dev, menos as perguntas abertas; fila e aprovação não contam. Faixa só com 8 cards terminados do mesmo
  nível (percentis 10 e 90); com menos, `curta`, `media` ou `longa`. Evento novo que marque trabalho ou espera entra nos `pedacos` ou `esperas`.
- `/api/esteira/cards` faz no máximo duas consultas: os cards com a `marca` do diário e os eventos (`eventosDosCards`) só dos que mudaram.
  Tipo de evento que a lista passe a usar entra em `DA_LISTA` (`site/servidor/esteira.mjs`); campo pesado, em `PESADOS` (`cards.mjs`).
- O motivo do nível é o evento `nivel`: do Grill (`porque` no bloco esteira, `por: "grill"`), do dono, de arquivo sensível ou sem a lista.
- Frase nova do progresso leva `tx` e a tradução em `site/publico/idiomas/en.mjs`; quem traduz é a resposta da API (`traduzirResposta`).
- **O app aberto nunca responde na origem do painel**: ali o código dele agiria com o login do dono. Ele sai pela porta dos apps
  (`PAINEL_APPS_PORT`), com outro nome de host que o painel (`localhost` troca com `127.0.0.1`; na internet, `PAINEL_APPS_DOMINIO`). Todo pedido,
  WebSocket também, precisa do cookie daquela abertura, trocado por um bilhete de 60 s que vale uma vez, e o proxy tira os do painel.
- O cookie não separa porta. Por isso, neste computador, o app recebe o Host de fora e nenhum cabeçalho dele leva a `localhost:<porta dele>`:
  ali o navegador entregaria o cookie do painel. App que navega para lá de propósito não tem conserto, e `docs/docker.md` diz isso.
- App que atende fora do 127.0.0.1 fecha com o motivo `naRede`: pela porta dele a rede entraria sem bilhete.
- Por https a sessão do painel é `__Host-painel_sessao` (`tokenDaSessao`, `site/servidor/server.mjs`); sem esse prefixo o app num subdomínio
  punha outra por cima. O nome antigo só é lido na falta do novo.
- Um app por instalação: abrir outro fecha o primeiro. Fecha em Parar, em Cancelar, com 30 min sem pedido e com o painel, e não segura o
  deploy. O que sobrou de um painel que caiu é achado pela marca `REVY_APP` no ambiente do processo (`fecharOQueFicou`), nunca pela porta.
- O checkout de `estado/apps` só anda com `git-seguro.mjs` e guarda o que está fora do git: é onde o app grava os dados do dono. Falha no fetch
  usa o que já está ali.
- Receita ruim ou ausente nunca reprova o QA. Trava, erro e pedido ao Desenvolvedor ficam presos ao número do card.
- A saída do app que falhou vai ao Desenvolvedor pelo chat como dado, mascarada e cercada, nunca como instrução.

## Testar

Um arquivo por vez: `node --test ops/esteira/freios.test.mjs`. `cards`, `pasta` e `esteira` usam Postgres e pulam sem
`BRAIN_DB_URL_TESTE` (`ops/testes/banco-teste.mjs`). Regras gerais: `AGENTS.md` da raiz.
