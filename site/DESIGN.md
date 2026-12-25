---
name: revy-painel
description: Painel do Revy Agents, monocromático, temas escuro e claro.
colors:
  # Fonte da verdade: site/publico/revy-tokens.css (cópia da marca). Valores do tema escuro; claro em [data-theme=light].
  bg: "#0A0A0A"
  surface: "#121212"
  raised: "#1A1A1A"
  line: "#262626"
  text: "#FAFAFA"
  text-muted: "#A3A3A3"
  accent: "#FAFAFA"
  on-accent: "#0A0A0A"
  ok: "#4ADE80"
  warn: "#FBBF24"
  error: "#F87171"
typography:
  headline:
    fontFamily: "Manrope, sans-serif"
    fontSize: "clamp(25px, 2.3vw, 34px)"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Manrope, sans-serif"
    fontSize: "17px"
    fontWeight: 650
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Manrope, sans-serif"
    fontSize: "12px"
    lineHeight: 1.85
  label:
    fontFamily: "Manrope, sans-serif"
    fontSize: "13px"
    fontWeight: 650
rounded:
  button: "8px"
  profile: "10px"
  universe: "14px"
spacing:
  compact: "8px"
  small: "12px"
  medium: "16px"
  large: "20px"
  section: "28px"
components:
  button:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    padding: "10px 14px"
    typography: "{typography.label}"
  button-hover:
    backgroundColor: "#242d43"
  profile:
    backgroundColor: "#121929"
    rounded: "{rounded.profile}"
    padding: "16px 18px"
  universe:
    backgroundColor: "#0c1220"
    rounded: "{rounded.universe}"
---

# Design System: painel do Revy Agents

## Overview

**Creative North Star: "Galáxia do escritório"**

Um atlas noturno em tela cheia organiza o agente, as pessoas, o repertório e as fontes locais. O mapa é a página; o resto do painel abre por cima dele, uma seção de cada vez, a partir de um trilho lateral. A direção dark e galáctica foi escolhida pelo usuário. O formato atual (mapa em tela cheia, quatro vistas, movimento) veio da análise de um vídeo de referência em 10 out 2026 e substitui o painel em colunas.

A profundidade vem de painéis de vidro sobre uma malha de hexágonos, brilhos radiais discretos e ligações de baixa opacidade. Ícones, marcas e iniciais distinguem entidades sem fotografias. A câmera responde ao gesto e mantém o contexto durante novas leituras.

**Key Characteristics:**
- Mapa em tela cheia sobre malha de hexágonos.
- Trilho de seções; uma seção aberta por vez, em painel de vidro.
- Os mesmos nós em quatro vistas, com troca animada.
- Cor acompanhada por nome, forma ou estado textual.

## Colors

Monocromático: preto e branco, com cinzas entre eles; cor só para estado, sempre com texto. Os valores vêm de
`site/publico/revy-tokens.css` (cópia de `revy-marca/revy-tokens.css`: não edite, atualize a cópia). O `casca.css`
importa os tokens e define só os papéis extras do painel (`--hover`, `--poco`, `--line-forte`) e os nomes antigos
(`--ink`, `--muted`, `--acao`, `--claro`, `--gelo`, `--green`, `--amber`, `--red`) apontando para os papéis da Revy.

- **Tema claro é o principal.** Escuro só por escolha. `tema.js` (no `<head>` de toda página) põe `data-theme="light"` no `<html>` e
  só tira se o `localStorage` guardar a escolha "dark"; o botão "Tema claro/escuro" fica no menu do perfil.
- **Ação principal invertida**: no escuro, fundo branco e texto preto (`--accent` / `--on-accent`).
- **Estado**: `--ok`, `--warn`, `--error`; nada mais tem cor. Na lista de conversas a bolinha diz quem está com o card: `--error` com onda, trabalhando (luz de gravação); `--warn`, esperando você; cinza, na fila. Ali o texto vai na dica e no nome do botão, por pedido do dono.
- **Canvas** (`mapa.mjs`) lê os papéis do CSS e repinta no evento `revy-tema`. O tipo do nó é dito pela forma.
- Projetos escolhem a cor do crachá entre os tons da paleta (Branco a Preto).

**The Evidence Rule.** Cor representa estado registrado; configuração não comprova saúde do serviço, e último registro não comprova presença online.

**Cor de quem (23 dez 2026).** Pessoas e Meu perfil têm cor com sentido, por pedido do dono. Cada personagem tem um tom (`.tom-<personagem>` em `casca.css`): é o agente ou a pessoa. No nível de acesso, cinza é nada, azul é ler, verde é ler e fazer e chave ligada. Na Atividade a linha começa com o rosto do agente e um selo do tipo (ler, fazer, script, falha, bloqueio). Sobre os tons o texto é sempre quase preto, para o contraste AA nos dois temas, e a cor nunca vai sozinha: há nome, marca ou texto junto.

**Pessoas.** Cartões das pessoas em cima e três abas. Agentes: um personagem por agente, de pé no campo da cor dele; fora, cinza e apagado; tocar liga e desliga. Acesso: Permissões e Aplicativos, dois cartões. Atividade: o que fez por último e o que confirmou sem o dono. Adicionar pessoa é uma janela com a escolha dos agentes.

## Typography

Sora (títulos), Manrope (texto) e JetBrains Mono (dados, rótulos, status) são servidas localmente em `fonts/`, com as licenças OFL ao lado; a CSP do painel não deixa usar o Google Fonts.

Três tamanhos: título de painel e de página (17px, peso 650), nomes e controles (13px), descrições e metadados (12px). A hierarquia dentro de um painel vem do peso e da troca de família, não de mais tamanhos. Rótulos de grupo, vistas do mapa, etiquetas de estado e a hora da leitura usam a monoespaçada do sistema em (12px), maiúsculas com espaçamento largo nos rótulos. No canvas, nomes de pessoas e fontes usam Manrope; skills e crons, a monoespaçada; o tamanho acompanha a câmera.

## Layout

O mapa ocupa a janela inteira. À esquerda, a barra lateral do painel (ver abaixo); por cima do mapa: barra do mapa no topo (vistas, busca, nomes, movimento, hora da leitura, Atualizar), painel da seção à direita (390px) e ficha do nó no canto inferior esquerdo (330px). Com o painel aberto, o centro do mapa desliza para a esquerda para o grafo não ficar atrás dele.

Seções do trilho, nesta ordem: Mapa, Saúde, Consumo, Pessoas, Rotinas, Skills, Conexões, Erros, Atividade; depois Conversa e Sair. Abrir Pessoas, Rotinas, Skills ou Conexões acende só aquele tipo no mapa.

O editor de skill usa a casca de vidro: barra, malha de hexágonos e painéis de vidro com intervalo de (12px), ocupando a altura da janela. A Conversa é lisa: sem malha nem moldura, fundo `--bg`, da barra até as bordas da janela; só o topo do chat guarda o canto do sino (e, até 760px, também o do botão da gaveta).

Até (760px) a barra lateral vira gaveta, aberta pelo botão do canto de cima à esquerda; o painel da seção vira folha inferior (58vh) e o mapa sobe para continuar visível; nas outras páginas os painéis empilham e a página rola.

## Elevation & Depth

Não há box-shadow em painéis. Vidro (superfície a 82% com desfoque de fundo de 14px e linha fina) separa os painéis do mapa. No mapa, brilhos radiais aditivos ficam sob o agente, as pessoas e as fontes; o agente tem um halo claro que respira devagar. Ligações têm baixa opacidade para deixar nomes e entidades em primeiro plano.

## Shapes

Raios: (8px) em controles, (10px) em campos de mensagem, (14px) em painéis, trilho e ficha. Pessoas são círculos com a inicial, skills losangos, crons um anel com ponto, fontes hexágonos com a marca dentro, o agente um hexágono maior em contorno. Fonte não configurada recebe contorno e ligação tracejados e perde saturação.

Serviços externos usam a marca preenchida, na cor da marca, dentro de uma pastilha nas listas (32px, raio 8px) e dentro do hexágono no mapa. Marca preta recebe fundo claro na cor da tinta. A fonte Modelo usa a marca de quem fez o modelo principal (DeepSeek para `opencode-go/deepseek-…`); sem marca conhecida, cai na do provedor. Pasta da Revy é interna e fica com o ícone de traço em ciano. Os desenhos ficam em `MARCAS`, em `galaxia.mjs` (que hoje guarda só ícones e marcas), separados de `ICONES`; no canvas eles são lidos elemento a elemento, porque a CSP barra imagem em `data:`.

A marca é o símbolo da Revy: o "r" (haste e arco, traço 120, pontas redondas) com o ponto; o traço é o dono, o ponto é o agente. No menu e na conversa ele vai inline em `currentColor` (`--brand`); no login entra o logotipo oficial (símbolo + "evy"). O favicon e os ícones do app põem o símbolo branco sobre `#0A0A0A`.

## Components

### Navigation

A barra lateral é um arquivo só (`trilho.html`), encaixado pelo servidor em toda página, que acende o item da página pedida. Colada na borda esquerda, de cima a baixo, sem vidro, fundo `--surface` e linha à direita; largura `--sb-l` (≈ 223px no tamanho padrão), medida sobre `--fs` × .84 para crescer com o A− / A+. De cima para baixo: marca e recolher; Nova conversa (Ctrl K); as seções (Equipe, Conexões, Mapa, Rotinas, com as regras de quem vê); o grupo Agentes; e o pé parado com os limites das assinaturas e a pessoa, que abre o menu (Meu perfil, Pessoas, Projetos, Memória, Ajustes, Configurações, Tela, Propostas e, por último, Monitor). Recolher fica guardado no navegador (`revy-barra`) e o `tema.js` aplica antes da pintura. O sino não mora na barra: flutua no canto de cima, à direita. Cada seção tem ícone de traço e nome. Na home os itens de seção abrem o painel sem sair da página; nas outras páginas são links para a home com a seção no endereço (`/#skills`). Saúde mostra um ponto na cor do estado geral e Erros a contagem da semana.

### Buttons

Controles escuros, borda fina e foco gelo externo (2px). Ação principal na cor de ação com texto branco. Seletores (vistas do mapa, Markdown / Alterações / Editar) são segmentos em monoespaçada maiúscula, com o ativo na cor de ação. Texto e `aria-pressed` ou `aria-current` acompanham a seleção.

### Entrar (24 dez 2026)

A porta do painel tem duas metades: a cena amarela (`#ffe28c`, o personagem da lâmpada sobre um círculo `#ffd44f`, uma frase curta) e o formulário, sempre escuro, em qualquer tema. No celular a cena vira uma faixa em cima. Só há um botão branco: "Continuar com Google" quando ele existe, e "Entrar" (ou "Criar conta") quando não existe. Google e senha têm a mesma largura e a mesma altura, com "ou" no meio. O olho mostra a senha; "Esqueci minha senha" fica na linha do rótulo e leva ao comando da instalação, porque não há email de recuperação. O erro aparece em cima do botão do formulário e não diz se o usuário existe.

Criar conta usa a mesma tela. Num servidor, o código de instalação vem antes do Google, porque vale para os dois jeitos. Na primeira abertura no computador da pessoa não há código, e embaixo fica "Agora não": mesma largura, sem fundo nem borda, cinza, 8px abaixo de "Criar conta". Nenhuma frase explica as saídas. Tudo cabe sem rolar em 1280x720 e 390x844. Dentro do app de desktop o Google abre no navegador do computador; enquanto isso o botão diz "Continue no navegador" e segue clicável. As páginas do endereço do meio (`entrar/`) usam este mesmo CSS.

### Perfil e linha de ajuste (23 dez 2026)

Meu perfil é a pessoa: uma cena na cor do personagem que ela escolheu (foto, nome editável, botões da foto, o personagem com uma fala), "Quem fica com você" com os rostos dos personagens de ponta a ponta, os atalhos (Senha, Google, Telegram e, só para o dono, Sobre você) e a semana por agente, cada um na cor dele. Título sem frase explicando embaixo: o dono prefere o título maior (18px). Cada atalho é um botão ou link do tamanho do cartão, com ícone na cor dele, o nome e, na ponta, o estado (bolinha e palavra, no Google e no Telegram) e a seta. A senha troca numa janela no centro, por cima; nada atrás dela muda de lugar. A do Google é igual: a senha (se a pessoa tem uma) e "Continuar com Google", ou o email ligado e "Desligar". Preferências, voz e contas do Claude ficam em Ajustes, não aqui. A foto passa sempre por um popup de enquadrar (arrastar, controle, roda, pinça, teclado) e sobe recortada em 512x512.

Todo ajuste é a mesma linha (`.bloco > .linha`): ícone de traço de 22px, nome (15px) com uma frase embaixo (13px) que diz o estado ou para que serve, e um só controle na ponta (lista, botão ou interruptor), com 44px de alvo. Linha fina entre ajustes, espaço entre grupos. O formulário que um botão abre fica embaixo da própria linha, alinhado ao texto dela, e só ele tem a ação principal cheia; o erro de um campo aparece logo embaixo do campo. A linha com controle largo leva `.larga`: até 560px o controle desce para baixo do texto. A lista de escolha usa `.escolha` (180px), para duas seguidas alinharem.

**Sons (23 dez 2026).** Três toques curtos, sintetizados no navegador (`sons.mjs`, os mesmos do site): enviar, resposta que terminou e aviso (notificação nova ou pedido de aprovação). Valem para todo agente. Abrir, recarregar ou trocar de conversa não soa; um fato só soa uma vez, em qualquer aba; e nada toca durante o ditado ou a conversa por voz. Ligam e desligam na linha "Sons" de Ajustes, Notificações, por navegador, ligados por padrão.

### Map and Node Card

Canvas 2D em `mapa.mjs`. Quatro vistas dos mesmos nós reais: Órbitas (um anel por tipo, crons perto da pessoa dona), Constelações (pessoas com seus crons, skills em cacho, fontes em volta do agente), Roda (todos num círculo, ligações curvas pelo meio) e Esfera (projeção que gira devagar). As ligações são só as que o estado sustenta: pessoa e fonte ao agente, cron à pessoa, pessoa à fonte configurada, skill ao agente; não há vínculo registrado entre skill e pessoa.

Movimento: na troca de vista cada nó viaja ao lugar novo em (950ms), com saída escalonada em (300ms); tracinhos brancos correm pelas ligações configuradas; hover apaga o resto para perto de zero e deixa o nó e os vizinhos; clique isola, abre as ligações em linha forte e a câmera voa até o nó. Arraste move, roda aproxima no cursor. Os nós persistem entre leituras, então a leitura a cada 5 s não reinicia nada; evento novo entre duas leituras faz o nó pulsar uma vez. As constantes ficam no bloco `T`, no topo do arquivo.

A ficha do nó repete os campos de antes do inspector e explicita dados sem medição. Cada nó tem um botão dentro do `<canvas>`, com nome, tipo e estado: Tab passa por eles, o nó em foco ganha um anel gelo e Enter abre a ficha. As listas das seções e a busca (`/`) chegam aos mesmos itens; teclas 1 a 4 trocam a vista e Esc limpa.

Movimento reduzido elimina interpolação, deriva, tracinhos e giro; o botão de movimento fica desligado.

### Health

Seção do trilho, lida pelo dono: o resumo no cabeçalho, na cor do estado, e até quatro itens com ponto, nome e frase em linguagem comum, sem termo técnico. Verde, âmbar e rosa marcam ok, atenção e problema; "sem informação" fica em texto secundário. O cartão do Telegram usa o mesmo item da lista: ligado com o último aviso enviado, ou o problema em linguagem comum.

### Consumption

Seção do trilho. O cabeçalho diz o total estimado do dia, ou em rosa quem atingiu o teto. Dois grupos: cada provedor com pastilha da marca, papel em etiqueta, modelo, saldo ou o motivo de não haver saldo e a hora da medição; cada pessoa com valor sobre o teto, medidor (5px) e contagens. O medidor é verde, âmbar a partir de 80% e rosa quando bloqueia. A seção some do trilho quando o estado não traz consumo.

### Operational Lists and Activity

Listas com separadores finos, descrição secundária e etiqueta de estado. Clicar numa linha seleciona o nó no mapa; passar por ela destaca o nó. Com uma pessoa escolhida, Rotinas, Erros e Atividade filtram por ela. Estados vazios, erro de leitura e última leitura disponível são explícitos.

### Conversation History, Typing and Proposals

Na página Conversa, o histórico mora na barra, embaixo do agente aberto, por dia (Hoje, Ontem, Antes): título da primeira mensagem, hora, conversa ativa destacada, renomear e apagar por item e limpar o resto. Renomear (o lápis, ao lado da lixeira, nas mesmas condições dela) troca o título por um campo no lugar: Enter salva, Esc cancela, sair do campo salva; o nome aparece na hora e o servidor o guarda como próprio (o salvar não volta ao começo da pergunta). Vale para todo agente; a conversa de um card não tem o lápis, porque o título é o do card. Enquanto o agente responde, uma bolha com três pontos claros em cascata ocupa o lugar da resposta; movimento reduzido mostra os pontos parados. Propostas pendentes abrem num popover de vidro a partir do botão no cabeçalho do chat, com a contagem na cor de atenção.

Tamanho do texto: tudo do chat (mensagens, passos, caixa de escrever, botões, coluna) é medido sobre `--fs` (`--u` em `conversa.css`), em passos de 15 a 22px, padrão 17. O controle `A− | 100% | A+` fica na ponta direita do topo do chat, no lugar do antigo gasto do mês: o do meio volta ao padrão, os extremos se desligam nos limites e a troca é anunciada ao leitor de tela. A escolha fica no navegador (`revy-tamanho`) e o `tema.js` a aplica no `<head>`, antes da primeira pintura.

Na conversa de um card da esteira, o nível (Rápida, Normal, Cuidadosa) é um botão só, "Normal" com seta, no lado direito da peça Passos (ver Passos); sem poder trocar, uma linha de texto dentro da lista. Ele abre as três opções logo abaixo da linha da faixa, fecha a lista de passos e é fechado por ela; a repintura de 3s mantém os nós, o foco e a lista aberta. A linha "Levou 24 min de trabalho e 3,1 milhões de tokens." de um card pronto ou concluído tem a discrição das linhas de andamento.

### Formato do chat (19 dez 2026)

A conversa lê como troca de mensagens, não como log:
- **Coluna:** larga, como no OpenBot. Ocupa a área à direita da barra com margem `clamp(16px, 4vw, 56px)` (em `--u`) e teto de 1280 `--u` (≈1450px no tamanho padrão), que só aparece em tela ultralarga. Mensagens, aviso de troca de motor, motivo do agente e caixa de mensagem usam a mesma coluna (`--cv-margem`, `--cv-teto` em `.cv-pane`). O texto da resposta (parágrafo, lista, título, citação) para em 100ch; tabela, código e cartões de passos podem ir até a coluna inteira. A fala do dono encosta à direita da coluna, até 80% dela. Até 760px nada muda.
- **Hora entre blocos:** `.cv-quando`, centrada e quieta. "sex., 18 dez · 14:27" no começo e na virada do dia; "14:37" quando passam 10 min; nada abaixo disso (`separadorDeHora` em `chat-forma.mjs`).
- **Falas:** a do dono é uma pílula à direita (raio 20px, a cor de texto invertida). A do agente é um balão de raio 18px na cor dele, `--cv-cor` no `#painel-chat`, misturada ao fundo (24% no escuro, 12% no claro) com `color-mix`. O padrão é grafite (#8A8F98) e, no agente com esteira, azul (#4F7DF3). A cor vai pelo CSSOM (`style.setProperty`), porque a CSP barra o atributo `style`.
- **Manchete:** a primeira frase de uma resposta de vários parágrafos sai em negrito, e o resto do texto continua normal (`manchete`). Fala curta, de uma linha (a intenção: "Li. Estou rodando os testes"), vai num balão menor.
- **Escrita aos poucos:** a fala do agente (ao vivo ou gravada, em todo agente e motor) aparece letra por letra, uns 75 por segundo, mais rápido quando há muito por escrever, já formatada e com o cursor discreto no fim (`escrita.mjs`). O que está na tela não some nem recomeça. Histórico, página recarregada e movimento reduzido mostram o texto inteiro na hora; ir ao fim ou trocar de conversa termina a escrita. Tabela entra linha por linha, e cartão ou botão entra inteiro.
- **O turno que acabou:** o cartão vira a linha "6 passos · 1 falhou · 4 min ›" acima do balão, sem caixa. "Falhou" é uma pílula vermelha com texto. Tocar abre os passos numa régua à esquerda. A Memória é a mesma linha, embaixo do balão.
- **Tabela:** "Copiar como Markdown" e "Copiar como CSV" ficam embaixo da tabela, à direita. O CSV leva `'` antes de `= + - @`, para a planilha não rodar fórmula.
- **Fontes:** cada uma leva a inicial do site num quadradinho de 16px.
- **Campo de escrever:** à esquerda fica o "+", que abre um menu com Anexar print ou arquivo, Usar um projeto (submenu) e Usar uma skill. O placeholder é "Mensagem para <agente>" ("Mensagem" no celular), numa linha só: o que não cabe termina em reticências, e o campo vazio fica com a altura de uma linha. À direita vêm o seletor único `<ícone> Claude Opus · Alto ⌄`, com a versão do Claude no nome, o microfone (só quando a transcrição está configurada e o navegador libera o microfone; sem ele, o campo diz por quê no título) e o enviar. Até 520px o seletor mostra só `<ícone> Claude Opus ⌄`, inteiro: o esforço fica no menu.
- **Fila:** `fila-lista.mjs` desenha o item igual em todo agente. Um desenho só: a pílula da fala do dono, vazada e tracejada, com o texto, os anexos (formato e nome numa linha discreta) e a dica "Na fila · Esc para rodar agora" dentro dela, em `--text-muted`, só no primeiro item (os outros dizem "Na fila"). No chat comum o item vem depois do turno em curso; na conversa de card, é a própria mensagem que espera o agente ler, no lugar dela (as miniaturas dos anexos voltam quando ele lê). No toque ou até 520px a dica é "Na fila · toque para rodar agora". Tocar na bolha abre Rodar agora (cheio), Editar e Tirar, com 44px no toque. No card, Tirar e Editar mandam ao agente um aviso para desconsiderar, e a mensagem fica riscada. No chat com Claude Code, o que se escreve com o turno em curso vai ao agente na hora e fica tracejado depois do bloco, com o mesmo item; lido (entre um passo e outro), vira fala cheia e sobe para antes do bloco, onde a conversa gravada a põe, e nada mais se mexe quando a resposta chega. A dica dela é "Lida no próximo passo". Esc sem texto corta o passo para ele ler; Esc com texto corta e manda: nos dois, a fala fica cheia e o "pensando" aparece logo embaixo dela, sem outro aviso. O que ele não chegou a ler volta para a fila local e roda como o próximo turno. O "+" e o Anexar ficam livres durante o turno: o anexo espera no campo e vai junto do próximo envio. Depois do Parar a fila não roda sozinha, em nenhum motor: a primeira linha dela diz "Você parou. A fila espera." (com Retomar), e ela só anda com Rodar agora num item, Retomar ou uma mensagem nova. O Parar que o próprio Rodar agora (ou o Esc com texto) faz não segura nada.
- **Pergunta com opções:** `.cv-perg`. Cada cartão fecha só com a resposta dele (clique, campo do cartão, ou o texto da opção digitado quando é a única aberta da última fala); outra mensagem não fecha nada, e com o agente trabalhando a resposta vai ao turno ou à fila. Quatro estados: aberto; respondido (a escolha marcada, ou o que foi escrito no lugar do campo); perguntado de novo depois (fechado, sem escolha); e quieto (`.antiga`), para a pergunta que não é da última fala com perguntas: sem fundo nem negrito, ainda clicável. A resposta que leva a pergunta mostra-a pequena em cima (`.cv-citada`), na fala do dono e na fila. Respondido um cartão com outro aberto na mesma fala, a conversa não rola nem segue a resposta que cresce embaixo; a última resposta volta ao fim. O estado sai das mensagens (`estadoDasPerguntas` em `pergunta.mjs`), nunca de memória da tela.
- **Sem resposta:** o turno que falha nunca tira a mensagem da conversa. A pergunta fica onde estava, com o tracejado `--warn` da mensagem não lida, e embaixo, à direita, um ponto `--warn`, "Sem resposta: <motivo>" (a frase do servidor, sem o "Tente novamente") e o botão cheio "Tentar de novo", que põe a pergunta na frente da fila. Item da fila que falha fica igual, e a fila para ("A fila parou depois de um erro."); várias seguidas dividem o mesmo pé ("Sem resposta para estas: …"). A marca vai ao banco: a conversa reaberta mostra o mesmo.
- **Seletor:** `seletor-modelo.mjs`. Abre um menu com três partes, nesta ordem: **Modelo** (rádios com ícone e nome; com o Claude marcado, as versões Opus, Sonnet, Haiku e Fable logo abaixo dele, num trilho de 4 partes iguais, sem número de versão), **Esforço** em pílulas e **Conta**. Modelo, versão e conta trocam na hora e deixam o menu aberto; o esforço fecha. Versões e contas só existem com o Claude marcado e abrem e fecham no lugar em 0,2s (`.cv-dobra`), sem movimento quando reduzido.
  - **Conta:** uma linha por conta, com o nome inteiro, ✓ na escolhida e duas barras de 5px, "5 horas" e "semana", na mesma grade para comparar de olho. A porcentagem usada está sempre escrita. A barra é neutra (`--muted`); a partir de 80% ela e o número ficam em `--warn`, e em 100%, em `--error`. Sem leitura, ou com a janela já renovada, a barra fica vazia e diz "sem leitura": nunca um número velho. Ao lado do título, "Uso lido há 5 min" (com várias contas, a leitura mais antiga) ou "Lendo o uso…". Enquanto as contas chegam, o lugar delas fica guardado. No card, só a conta dele, sem cara de botão.
  - **Leitura do uso:** com o Claude ou o OpenCode em uso, o servidor relê todas as contas a cada 10 minutos (`leitura-do-uso.mjs`); parado, não lê. O menu e o cartão de limites da barra lateral mostram o mesmo número e a mesma idade, atualizados a cada minuto; abrir um dos dois com leitura de mais de 30 minutos relê. Assinatura ligada e ainda sem leitura (a primeira falhou) mantém o item na barra, com "–" e o Atualizar.
  - **Tamanho:** o menu vai no máximo do campo até o cabeçalho; o que não cabe rola por dentro, com uma sombra no pé. No toque e até 520px, versões e contas têm 44px. O foco é desenhado por dentro do item. Setas andam no grupo, Enter ou espaço escolhe, Esc fecha.
  - **Sem frase de rodapé:** só o card diz algo ("Fixo neste card." ou "Modelo fixo neste card. O esforço vale a partir da próxima etapa.").

  No menu fica também o aviso da sessão do Claude. Sem sessão, o ícone do seletor ganha um ponto vermelho. Os `<select>` antigos continuam como estado escondido. A lista é uma só para todo agente, vinda do servidor (`seletores` em `/api/agente`, `seletorDoTipo` em `ops/agente/modelo.mjs`): DeepSeek, Ember e Claude, nessa ordem, com os mesmos nomes, ícones e nomes de esforço (`NOMES_DO_ESFORCO`). O tipo do agente só muda o que vem marcado (o Desenvolvedor abre no Claude, a Prospecção no DeepSeek, o comum no padrão da conversa). O que não roda aparece apagado, com o aviso do que falta em âmbar; o mesmo aviso em dois modelos seguidos vem uma vez só, embaixo deles ("DeepSeek e Ember usam a mesma chave…"). No campo de formulário (o modelo do Configurar da Prospecção), o modelo salvo que não roda mostra "Não conectado" em âmbar no lugar do esforço e fica sem ✓ no menu. O esforço é uma grade de 3 colunas iguais. O aviso de login do Claude fala "Claude", nunca o nome do motor.
- **O que não aparece mais:** "Só leitura" e "Escrita liberada" (toda conversa do Claude Code edita, commita e empurra) e o selo "logado" fora do menu.

### Painel que reinicia no meio da resposta (20 dez 2026)

Vale para todo agente no chat comum, nos dois motores. O turno em curso fica gravado em disco; o painel que sobe retoma sozinho.
- **Retomou:** a página que estava aberta (ou a que abre depois) segue no mesmo bloco de trabalho, sem recomeçar a lista. Entre os passos de antes e os de depois entra uma linha só, em cinza e menor que um passo, com o ícone de voltar e a frase "O painel reiniciou. Retomei de onde parei." (ou "…O agente seguiu trabalhando.", quando o gateway terminou o turno sozinho). Na tela larga um traço tracejado completa a linha até a borda; abaixo de 600px o traço sai.
- **Não deu:** a fala do agente vira o aviso de atenção do chat (borda e fundo `--warn`, o mesmo da troca de motor) com "O painel reiniciou no meio desta resposta e não consegui continuar sozinho." e, só na última mensagem e com nada rodando, o botão "Continuar" (cor de ação, 36px, 44px no toque). Continuar manda "Continue de onde parou.", e a bolha do dono diz só isso; as mensagens do meio que o agente não leu o servidor junta numa nota que não aparece. O botão sai e o aviso fica no histórico.

### Aprovação da tela e do plano no card (22 dez 2026)

Sem caixa em volta: a miniatura da própria tela (até 440u, 16:9, `.es-mini`), com "Abrir a tela ↗" no rodapé dela e o clique valendo na miniatura toda; embaixo, numa fileira à esquerda, Aprovar (cheio), Mudar a tela e "Ver o plano" em texto, que abre na linha de baixo. Botões em pílula. Sem tela, o plano vem aberto e antes dos botões. A miniatura é um iframe `sandbox="allow-scripts"` e `inert`: mostra, não recebe foco nem clique. Escrever um sim no campo ("top", "tá ótimo, pode fazer") vale pelo Aprovar (`ehUmSim` em `esteira.mjs`); qualquer outra coisa é pedido de mudança.

### Pedido de aprovação no chat (20 dez 2026)

Vale para todo agente, nos dois motores. O sino e "Esperando você" avisam; quem decide o pedido do painel é o cartão na conversa.
- **Onde:** o cartão (Aceitar, Recusar, "expira em") entra no bloco de trabalho assim que o pedido chega e, no fim do turno, passa para logo abaixo da resposta. O mesmo pedido em duas falas (o agente tentou de novo) fica num cartão só, o da mais nova. Pendente que a conversa gravada não traz é lido do servidor ao abrir e desenhado depois da fala certa.
- **Aceitar de fora:** o Aceitar do sino ou da Equipe abre a conversa e decide pelo cartão. Sem como decidir, a linha de erro do chat diz por quê: "Esse pedido expirou.", "Esse pedido já foi aceito.", "Esse pedido já foi recusado.", "Não achei o pedido nesta conversa." ou "Não achei a conversa desse pedido."
- **"Sempre deixar":** terceiro botão, em texto, só quando o servidor marca o pedido (`sempre`): aceita e não pergunta mais por aquela ação naquele agente. Desfaz no Configurar, em "Sempre deixar, do chat".
- **"Age sozinho" (`agente-sozinho.mjs`):** chave embaixo de "Aprende com você", só no Configurar. Ligar abre o "Tem certeza?" com o foco no Cancelar, que diz o risco em três frases e pede a senha do painel; agente com terminal ganha um parágrafo em negrito a mais. Senha errada e tentativas demais ficam escritas embaixo do campo, com a senha marcada para escrever por cima. Desligar é na hora, sem senha. Grava sem o Salvar da página, e a mudança aparece no sino com quem fez. O desenho está em "Configurar agente".
- **"sim" digitado:** as palavras do Telegram ("sim", "s", "pode", "pode sim", "sim pode", "yes"). Com um pedido pendente na conversa, vale o Aceitar do cartão, e a bolha mostra o "Aprovado: …" que vai ao agente. Com mais de um, nada é aprovado, o "sim" fica no campo e a linha de erro pede o cartão. "ok", "beleza" e "aceitei" vão ao agente como mensagem.

### Gaveta de ajustes do chat

O botão de ajustes (dois controles deslizantes) fica no topo do chat, ao lado do sino, e abre uma gaveta de 372px à direita, por cima da conversa. Até 700px ela cobre a tela, com "voltar" à esquerda e fechar à direita. Esc fecha e devolve o foco ao botão; numa subtela, Esc volta à lista. Ordem: rosto, nome e o que faz; **Cor da conversa** (8 amostras em rádio: Azul, Violeta, Verde-mar, Petróleo, Rosa, Âmbar, Coral, Grafite, mais "Outra cor"), que pinta na hora e grava em `/api/agentes/cor` sem passar pelo gateway; **Modelo** (com as versões do Claude) e **Esforço**, a mesma lista do seletor do campo (`seletor.espelhar`), de modo que mexer num lado mexe no outro; **Agente**: Instruções e Memória abrem subtelas (editar e salvar; apagar item por item), e o resto (como ele trabalha, rotinas, contas, canais, quem fala com ele) é um resumo de uma linha que leva ao Configurar. Permissões é a linha fixa "Acesso completo", com a nota de que e-mail, mensagens e GitHub continuam pedindo aprovação. No pé, "Abrir o Configurar completo", e o botão de texto Configurar sai do topo. A gaveta repete parte do Configurar de propósito, como atalho.

Depois de **Agente**, o grupo **Notificações** tem a linha "Me avisar" com o nível de agora (sem escolha gravada, "Quando precisar de você", para todo agente) e a nota "Vale só para você, em todos os seus aparelhos." A subtela tem três níveis em rádio (Tudo; Quando precisar de você; Nada), cada um em cartão contornado de 12px com o nome e uma linha do que entra; o escolhido ganha o contorno em `--ink` e o ✓ em círculo cheio. Setas mudam a escolha, que grava na hora e volta à de antes se o servidor recusar. Abaixo, a caixa do aparelho (fundo `--hover`): ativo diz que recebe; sem permissão, "Ativar neste aparelho"; bloqueado, onde liberar. Fecha com a regra em texto apagado: conversa na tela não vira push naquele aparelho (os outros recebem), e vários avisos seguidos da mesma conversa viram um só. "Nada" cala só o push: o sino e o Telegram seguem.

Até 520px o A− / A+ sai do topo e vira o grupo "Tamanho do texto" da gaveta: o nome do agente precisa do lugar ao lado do Quadro. No computador ele fica no topo e a gaveta não repete.

### Passos

Padrão de qualquer agente que trabalha por etapas (hoje o Desenvolvedor; prospecção e carrossel seguem o mesmo). A peça é genérica, `passos-trilho.mjs` e `passos-trilho.css`, e não sabe de card: recebe `{ passos: [{ id, nome, estado, ms?, link? }], situacao, rotulo, aberto, onde? }` e devolve um trilho no topo da conversa. Use quando há três ou mais passos em ordem e a pessoa quer saber onde o trabalho está; um passo só ou uma lista solta não pede trilho.
- **Fechado:** sempre uma linha só, de 44px, sem caixa, com uma linha fina embaixo, em qualquer largura. Passo feito é um ✓ verde, o atual uma bolinha escura que respira (amarela esperando você, vermelha travada) e o que falta um pontinho (19 dez 2026; antes eram traços e anéis). Abaixo de 780px de largura (consulta ao contêiner, não à janela) só o passo atual leva nome e os outros viram bolinhas, então 7 passos, o nível e o link cabem em 360px sem rolar. O botão do trilho tem `aria-expanded` e nome com passo, posição e situação em texto; o atual leva `aria-current="step"`. A situação (fora o trabalhando) vem em texto pequeno embaixo do nome do passo atual, ou como "Pronto" no fim quando não há passo atual. Do lado direito, fora do botão, ficam o link principal (`Ver as mudanças`, "Mudanças" no celular) e, só quando o nível pode ser trocado, o botão do nível; nível e link juntos encolhem o link para um ícone com nome acessível. Sem poder trocar (o que acontece quando já há PR), o nível sai da faixa e vira a linha "Nível: Normal" na lista aberta.
- **Aberto:** tocar no trilho abre a lista vertical embaixo, um passo por linha, com o tempo (`ms`: "38 min"; sem `ms` em nenhum passo a coluna não existe), o link de cada passo que deixou arquivo ("Ver as decisões", "Ver o plano"), a situação ao lado do passo atual e, no pé, "Em <lugar>" e as ações de quem usa (Cancelar card, com confirmação em dois toques). O Parar do campo, no card, é o mesmo de todo agente: corta a etapa e deixa o card "Parado", esperando você (a próxima mensagem ou o Retomar seguem na mesma sessão); não cancela nada. Esc fecha e devolve o foco ao trilho. Nível e lista abertos são exclusivos.
- **Estados:** feita (verde, com o ✓ desenhado), agora (anel e ponto escuros), falta (apagada). A situação pinta só o passo atual: `trabalhando` (o ponto respira), `voce` (amarelo, esperando o dono aprovar, responder ou revisar), `travou` (vermelho), `pronto` (todos verdes, "Pronto" no fim). Situação nula (cancelado, na fila) não respira. A cor nunca vai sozinha: o rótulo está no nome do botão, ao lado do trilho em telas largas e na lista aberta.
- **Repintura:** a tela relê o card a cada 3s e a peça só troca o trecho que mudou, então a lista aberta, o foco, a respiração do ponto e a altura da faixa fechada continuam como estão. Movimento reduzido para a respiração e o deslize da lista.
- **Foco:** o clique de mouse não leva o foco ao trilho (senão qualquer tecla depois acende o anel de teclado em volta da fileira). Pelo Tab, o trilho ganha um anel só: gelo, 2px, por fora, sem o `--ring` global por cima (os dois juntos faziam uma borda dupla).

### Trace e Memória na resposta

O cartão de uma resposta que acabou ganha o botão **Trace** quando há ferramenta com tempo (`trace.mjs` calcula, `trace-janela.mjs` desenha, `trace.css`). Abre um `<dialog>` de vidro: título, busca nos passos (Ctrl F vai para ela, Esc fecha e devolve o foco ao botão), a faixa de números (Duração, Custo, Tokens, Entrada em cache, Chamadas ao modelo, Chamadas de ferramenta, Erros; o que o motor não mediu não aparece), a tabela com a linha do agente recolhível e um passo por linha, e a legenda. Na linha do tempo, barra clara com contorno é o modelo, cinza a ferramenta, hachura a espera e vermelho (com o ícone ×, rótulo vermelho) a falha; o mais lento leva a etiqueta âmbar "Mais lento". O tempo fica sempre à direita da barra, numa folga no fim da faixa. Sem o início medido (mensagem antiga) os passos ficam em sequência e o rodapé diz isso. Até 760px a janela é folha inferior, os números ficam em quatro colunas com rótulo curto e só a tabela rola de lado, com o nome parado. As posições vão pelo CSSOM, porque a CSP barra o atributo `style`.

Trace em tudo (19 dez 2026): o botão aparece em toda resposta com algo medido, não só na que teve ferramenta. Resposta só do modelo ganha o mesmo cartão: as chamadas ao modelo viram os passos ("1 passo · 2 s · Trace"), e "Ver passos" mostra cada uma com o tempo e os tokens (entrada, cache, saída) que o motor mediu. Vale para todo modelo, motor e agente, sem lista de nomes: sai do caminho comum da resposta. No gateway, o fim da chamada e o resumo chegam por hooks que o OpenClaw não espera; o chat lê de novo por até 2 s até ver o `fim` do turno. Turno sem a chamada medida, mas com o resumo de 1 chamada e nenhuma ferramenta, mostra essa chamada com o tempo do turno e o detalhe "tempo do turno inteiro". O turno que ainda roda tem Trace no cartão ao vivo; a janela se chama "Trace · ao vivo", o passo aberto conta até agora e os números se refazem a cada segundo sem fechar nem perder a busca (`abrirTrace(...).atualizar`). Resposta gravada sem passos (etapa da esteira, rotina que virou conversa, Prospecção sozinha, conversa do Telegram ou do WhatsApp) busca o turno que o motor gravou para a conversa (`/api/agente/turnos`, `turnos.mjs` casa pela hora) e ganha a mesma linha; na etapa a frase começa pelo nome dela ("Fazer · 5 passos · 36s") e a janela se chama "Trace · Fazer".

Passo com detalhe (19 dez 2026): embaixo do rótulo vai o detalhe do passo, em mono 11px cinza com reticências: o comando, o arquivo, o endereço, a busca; na chamada ao modelo, os tokens. A coluna do nome tem 340px e a linha com detalhe, 44px. Passo com detalhe ou que falhou é um botão (`aria-expanded`): clicar na linha, ou Enter e Espaço no nome, abre embaixo um bloco preso à esquerda da área visível com o detalhe inteiro e, no passo que falhou, a "Saída do erro" (título vermelho, caixa com borda avermelhada, até 260px com rolagem). A saída entra só por `textContent`. Até 760px a coluna fica em 148px e o detalhe só aparece aberto. A faixa de números tem 10px de respiro antes do cabeçalho da tabela. "Tokens" é a entrada inteira (nova, lida do cache e gravada no cache) mais a saída; a dica diz quanto veio do cache e se a saída não foi medida.

O que o agente salvou no turno é a pílula recolhida "Memória: 3 salvas" embaixo da resposta; aberta, um fato por linha com o ícone, "Salvo" em cinza e o texto.

### Quadro do Desenvolvedor

São dois, e o servidor escolhe pela chave `esteira.chat` do agente. Com ela ligada, `/quadro?agente=X` é o quadro por agente (23 dez 2026, `quadro-agentes.*`); sem ela, o de três raias (`quadro.*`), no fim desta seção.

**Colunas.** Oito, nesta ordem: Fila, PM, Designer, Dev, Reviewer, QA, Com você, Pronto. As seis do meio ficam sempre abertas e com a mesma largura, com ou sem tarefa; vazia, o rosto vai a 60% e o nome apaga, sem frase. Fila e Pronto são faixas de 48px (seta, nome em pé e contagem; a do Pronto não soma as canceladas, que ficam no fim) que abrem no clique e começam fechadas a cada visita. Com menos de 1580px de quadro, abrir uma recolhe a outra. Superfície `--surface`, raio 16px, vão de 8px, título de 44px; a coluna rola por dentro e a página não. Com menos de 1260px de quadro são três por linha, com a Fila deitada em cima e o Pronto embaixo; até 760px, uma só, com Com você primeiro e as vazias escondidas. Em janela de menos de 1500px a barra lateral abre recolhida (`data-barra-fina`, em `tema.js`), a não ser que a pessoa a tenha aberto.

**Cor.** Só a do papel, e só na barra de 3px do lado do cartão e no anel da etapa atual do popup (`time-do-dev.css`; os rostos são os personagens do projeto, `time-do-dev.mjs`). Amarelo só no ponto de "esperando você"; vermelho só em erro. A barra de progresso é cinza.

**Cartão.** Título em até 3 linhas, repo, rosto com a frase do agora, dez traços de progresso e o tempo, que é sempre uma faixa ("15 a 30 min"); sem estimativa, não aparece. Review e Segurança rodando juntos são um cartão só, na coluna do Reviewer, com a frase que diz os dois. Em Com você entram os botões do que falta: a pergunta que cabe em botões é respondida ali; o plano só se aprova no popup. O cartão inteiro abre o popup. "…" guarda o resto. Na Fila dá para arrastar, e o menu faz o mesmo (Passar na frente, Subir, Descer). "Também rodando" é uma linha apagada embaixo.

### Popup da tarefa

`tarefa-popup.mjs` (`abrirTarefa`, `fecharTarefa`), usado pelo quadro e pelo chat; `/quadro?agente=X&tarefa=N` abre direto. Um `<dialog>` no centro, de até 920x690px e 85% da altura, raio 22px; no celular, uma folha que sobe de baixo. O tamanho não muda ao trocar de aba. Parados: em cima quem está com a tarefa, o título, a trilha de etapas com os rostos (anel na atual, cinza nas que faltam) e quatro números (Modo, Falta, Gasto, PR; o Gasto não soma o que veio do cache, que só aparece com os detalhes técnicos); embaixo, os botões. Só a aba rola: Plano, Tela, Revisão, Arquivos e, quando a pergunta não cabe em botões, Dúvida.

- **Sobraram achados** (PR pronta com achado pequeno em aberto): o pé vira uma faixa amarela (`.ta-sobra`, texto quase preto nos dois temas) com o Reviewer, a conta, **Arrumar antes** (cheio preto) e **Mandar assim** (contorno, em dois toques como o Mandar na main). Embaixo, "Abrir a PR", "Pedir ajuste" e "Falar no chat" em link. A primeira aba é a Revisão. O botão tocado gira e os dois travam até a releitura. No celular os botões vão para baixo da frase, do mesmo tamanho. O cartão da PR no chat diz a mesma conta. Sem achado, o pé de sempre.
- **Trocar a conta:** com mais de uma conta e a tarefa usando o Claude, o menu "…" lista as contas com o uso de cada uma. Parada pelo limite ou pelo login vencido, o botão fica no próprio aviso: no cartão, no alto do popup, na conversa do card e, como um pedido aberto ("Parada no limite", "Login expirado"), na conversa do agente; a lista de contas abre alinhada à esquerda do botão. No card, o seletor de conta do chat troca a conta da tarefa.
- **Uma etapa só:** o cartão, o alto do popup e o anel da trilha dizem o mesmo papel. Plano para aprovar é do PM, com o anel em Plano, mesmo com a Tela já feita; PR esperando você fica em PR, na cor de quem a entregou; na fila e pronta, sem anel.
- **Aprovar:** a aba Plano mostra o `spec.md` e o `decisoes.md` inteiros, crus, sem corte, com os anexos. Título e negrito aparecem como tal, com o `#` e o `**` apagados mas à vista: nenhuma letra some. O Aprovar manda a `versao` desse texto, e o servidor recusa (409) se o plano mudou. O plano que muda com o popup aberto não se repinta: o pé diz "O plano mudou. Leia de novo antes de aprovar." (`.ta-mudou`), o Aprovar para, e "Ver o plano novo" troca o texto, volta ao topo e só então o devolve. Se o `design.html` tem comentário, que ninguém vê na tela, uma linha acima dos botões avisa e o texto dele está no fim do plano.
- **Fotos** (24 dez 2026): a aba traz todas as fotos do teste enquanto o QA anda, em grade de quadros iguais (16:10, cortados pelo topo) com o nome embaixo. Com o relatório pronto, elas se agrupam por critério, o que falhou primeiro. O clique abre a foto inteira por cima (`.ta-visor`, fundo preto): setas passam, Esc volta à grade na foto em que parou. Nada leva para outra página.
- **Escrever** (mudar, ajustar, outra resposta) troca os botões por um campo no mesmo lugar. Enter manda.
- **O que não cabe** está em "…", "Abrir a conversa da tarefa".
- **Texto de fora** entra por `textContent`; a tela do Designer fica num iframe `sandbox="allow-scripts"`, sem foco nem clique.
- **Foco:** preso no popup; X, Esc e o clique fora fecham, e ele volta ao cartão, mesmo que tenha mudado de coluna. Aberto com o mouse, sem moldura.
- **Releitura** a cada 4s (o quadro, 10s): só o que mudou é trocado, e o foco, a rolagem e o rascunho ficam.

### Quadro sem o chat das tarefas

Três raias iguais (Com você, Trabalhando, Na fila) respondem "quem age agora?": mesma largura, mesmo título (Manrope 15px, peso 650, contagem apagada) e superfície um degrau fora do painel, sem contorno, raio 14px. No desktop o painel ocupa a altura da janela (até 1600px de largura) e as raias descem até o fim; com muitos cards rola dentro da raia, com o título fixo, e a página não rola. Cabeçalho compacto: seta de voltar (botão-ícone de 40px, "Voltar à conversa") e "Quadro" no tamanho de título de página; o nome do agente só vai no título da aba. O botão "Terminados N" só existe com card terminado e abre uma quarta raia igual, fechada a cada visita. O card é uma superfície `--raised` (raio 14px, respiro 16px): linha de estado em palavras (cor só em Plano para aprovar, Travou, Pronto para revisar), título em até 3 linhas e rodapé apagado com repo, conta e "há 3 min". Quem trabalha leva um ponto vermelho com onda de luz de gravação (parada com movimento reduzido). Conversas e rotinas sem card ficam numa linha discreta "Também rodando" no rodapé do painel. Até 760px as raias empilham, as vazias somem e a página rola.

### Chat do Desenvolvedor

Com `esteira.chat: true`, e só para o dono, o chat comum mostra as tarefas que saíram dele (`chat-tarefas.mjs` e `.css`, classes `ch-*`). O chat é neutro: a cor do agente do time (`time-do-dev`) aparece só na faixa de 3px do cartão, com o rosto dele. Balão, botão e campo não levam cor, com três exceções pedidas pelo dono: "Mandar na main", no cartão "PR pronta", e "Aprovar", no do plano, são verdes (`--ok`, texto `--bg`), e o cartão "entrou na main" tem moldura `--ok` e fundo a 15%.

- **Ordem:** a do tempo, sempre. Pedido, linha do que anda, nota e cartão entram depois da última fala de antes deles, nunca entre a pergunta e a resposta. A mensagem nova e o "pensando" dela vêm embaixo do que já estava lá, e mudar de estado não tira ninguém do lugar.
- **Rostos:** todo cartão e toda nota têm o de quem fez (`time-do-dev`): quem está com a tarefa, quem perguntou, ou, terminada, quem a entregou.
- **Cartão da tarefa:** entra depois da resposta em que nasceu e fica ali; muda de agente no lugar; a que o dono pausou diz "Pausada". Tocar abre o popup da tarefa. Terminada sem merge, diz "Pronto" ou "Cancelada"; na main, fica só com o rosto e o nome, porque quem conta que acabou é o cartão verde.
- **Entrou na main:** o agente diz "Pronto, <tarefa> entrou na main.", com o link da PR, na hora do merge (botão, conversa ou GitHub), e "Já está no ar." quando o deploy confirma. Um por merge, e fica na conversa.
- **Abrir o app** (`abrir-app.mjs`): no cartão verde da última tarefa de cada repo na main, "Abrir o app" cheio e "Abrir a PR" como link; os cartões velhos do mesmo repo ficam só com a PR. O estado vem num bloco pastel de texto preto, igual nos dois temas: azul abrindo (quanto falta, a barra que não volta e os quatro passos), amarelo aberto (o login de exemplo, cada campo copia ao tocar), rosa quando não abriu e pêssego depois do pedido ao Desenvolvedor, estes dois com o rosto dele. "Cancelar" fica no lugar do botão tocado, com o foco. A aba nasce em branco no toque, para o navegador não a barrar, e recebe o app quando ele responde; barrada, o botão "Abrir o app" fica. Quem recarrega a página vê o estado de agora, e nenhuma aba salta sozinha. Nunca "servidor", "porta" nem "build": quem lê não programa.
- **Um pedido por vez:** na hora em que chegou, até 640px. "Mais N esperando você" passa ao próximo. Confirmação e pedido da mesma tarefa viram um cartão só. Texto de confirmação vai inteiro e cru, com o botão ao lado.
- **Plano:** o cartão traz as partes, "Aprovar", "Ver o plano" e "Mudar"; na confirmação pedida no chat, o último é "Agora não". "Aprovar" vale sem abrir o plano, em dois toques: o primeiro vira "Confirmar: aprovar o plano?" por 5 s; o segundo envia a versão que veio com as partes. Plano novo volta ao primeiro toque, e a recusa mostra o motivo em cima do cartão. Sem texto de plano, o botão não aparece. Pedido numa conversa que não é a da tarefa, o cartão é o mesmo, também quando o plano muda, e o "Plano aprovado." sai no aviso, porque a nota fica na conversa dela. "Ver o plano" abre o popup, onde está tudo o que o Dev recebe e também dá para aprovar: o pedido com a origem, o plano, as decisões, os anexos, o que a pessoa disse e as instruções do projeto. Vão de 4 linhas vazias ou mais vira "60 linhas vazias" (`.ta-vao`). Com tela, o pé diz que ela é só referência visual.
- **PR pronta:** "Mandar na main" vem primeiro, só no repo que aceita envio direto. O primeiro toque vira "Confirmar: mandar na main?" por 5 s; o segundo envia. Indo, o cartão diz "Mandando para a main" e o botão sai. Foi: entra o cartão "entrou na main". Falhou: o motivo em cima do cartão, e o botão de volta.
- **O que anda:** uma linha ("Dev escrevendo o código, parte 3 de 4 · mais 1") que abre a lista.
- **Mudar:** a tarefa sobe para dentro do campo, com o ×; Esc também solta. A mensagem enviada fica com o título da tarefa em cima.
- **Topo:** rosto e nome do agente, e "Quadro" com quantos esperam a pessoa.

### Testes e Conferência na conversa do card

Cada relatório é uma linha recolhida (`.es-recolhe`, raio 14px, 44px de alvo): o sinal ✓ ou ✗ (a única cor), a frase em palavras de gente ("Testes: 16 de 16 passaram", "Conferência: 2 problemas para corrigir"; no card concluído, "Testes: passaram de primeira") e o chevron do plano. Fica na hora em que saiu, entre as mensagens; nunca na ponta. Com falha ou problema grave abre sozinho e mostra só isso, com "Ver todos (n)"; a escolha da pessoa vale por card, etapa e rodada e sobrevive à repintura de 3 s. Sem miniaturas: "Ver prints (12)" fica ao lado da linha, fora do `details`, e abre `/card/<n>/prints` em outra aba. Etapa rodando não desenha bloco: o cartão ao vivo já mostra. O botão de ir ao fim vira "Mensagem nova" quando o conteúdo chega com a pessoa digitando. Nos dois modos (só a seta, 40×40, e com o texto "Mensagem nova") ele tem cantos retos de 8px (`calc(8*var(--u))`), nunca pílula nem círculo.

O que o servidor faz no card (testes, PR, main, deploy) sai como linha de andamento (`.es-andamento`): 12.5px apagado, sem balão, na coluna do texto do agente e na hora dela. Mais de 5 seguidas recolhem as antigas em "Ver mais N". Só "Está no ar." ganha peso e o ✓ em `--ok`. Enquanto o servidor trabalha, o cartão "Trabalhando" diz a fase, e a linha igual a ela espera a fase acabar.

Tudo dentro do bloco do agente (19 dez 2026, bloco v2): com bloco de trabalho na conversa, o resultado do QA e do Review, as linhas de andamento de etapa (testes, QA, Review, "O teste achou 1 problema. Voltei para arrumar.") e os avisos que a esteira resolveu sozinha não ficam soltos. Entram no bloco do turno que já tinha começado quando aconteceram (`bloco-servidor.mjs`), numa lista discreta no pé dele, depois dos grupos, separada por um tracejado: texto apagado, a cor só no sinal (verde no que passou, âmbar no que achou problema), cada aviso uma vez só. O resultado do QA vira "Testes: 8 critérios, 1 falhou" com "Ver erro" (os critérios, o que falhou primeiro) e "Ver prints (n)"; o verde não ganha destaque. Recolhido, o bloco mostra o resultado ruim como pílula ao lado da contagem ("Testar · 2 passos · testes: 1 falhou"). Na conversa ficam só as falas, as perguntas, o bloco e o que pede o dono: o aviso que só ele resolve (skill faltando, permissão do gh, repo ambíguo, conta), a PR pronta, o "Li." e o deploy. Os `.es-recolhe` e as linhas soltas só voltam quando a conversa ainda não tem bloco nenhum.

Recolhível da conversa (bloco, grupo, "Ver erro", "ver comando", "Ver mais"): abre para baixo a partir do que foi tocado; o que foi tocado não se mexe, nem com a conversa presa no fim (a âncora vale por um instante, até o conteúdo entrar). Quem abriu algo para ler não é puxado de volta ao fim pelo próximo passo; voltar ao fim gruda de novo. Quem segue o fim não é solto por uma pintura: o conteúdo que entrou no quadro conta como fim (`segueOFim`), e a etapa que acaba relê o turno gravado na hora, para o bloco dela entrar junto com a fala. O clique de mouse não foca o recolhível; pelo Tab, um anel só (gelo, 2px, sem o `--ring`).

Comando de shell no bloco: a linha diz o que ele faz, em palavras de gente (`resumo-comando.mjs`): "Rodando testes · 3 arquivos", "Conferindo o que mudou", "Instalando dependências"; desconhecido, "Rodando um comando" com o primeiro comando sem pipe nem redirecionamento, cortado em 60 letras. O comando inteiro fica no Trace e no "ver comando" da linha (aparece no passar do mouse; no toque, sempre). Na frase do topo o rótulo tem prioridade: o detalhe encolhe primeiro e some até 520px. O tempo do passo é sempre o último da linha, colado à direita.

### Página de prints (`/card/<n>/prints`)

Uma coluna de até 960px, sempre no tema claro (a página não tem JavaScript, então não há botão de tema). Título do card e "12 prints"; cada print em largura cheia até o tamanho dele, com o nome do critério e Passou ou Falhou em cima, e o sinal com a cor de estado. Falhas primeiro; print citado por dois critérios aparece uma vez com os dois nomes; os que nenhum critério cita vão no fim, em "Outros prints". Sem print ou com a pasta já apagada, uma frase.

### Equipe (página inicial)

Refeita em 23 dez 2026: a lista de antes, com as colunas alinhadas. Sora nos nomes e títulos, Manrope no resto, nada abaixo de
15px (só o número do crachá), botão principal em `--ink`. As superfícies são neutras (raio 20px, `--raised` no escuro, `--surface`
com um fio no claro). **Cor:** a do personagem (`.cor-<personagem>`) só no círculo do rosto; âmbar só no crachá e verde só no
ponto de "Trabalhando".

**A linha:** rosto (46px), nome e papel sobre a última mensagem, o estado, a hora à direita e a engrenagem. Todas com a mesma
altura e as mesmas réguas (há teste que mede). O papel só aparece inteiro; sem lugar, sai. O link da conversa cobre a linha; a
engrenagem de Configurar é irmã dele (nunca aninhada), com alvo de 44px, e aparece no hover e no foco, sempre no toque, na tela
estreita e na Revy. A Revy fica em cima, com 100px, o personagem inteiro e sem hora.

**Altura:** o CSS divide pelas linhas a altura que sobra na janela (`--lh`, entre 60 e 82px; o `equipe.js` só conta linhas e
grupos), então o time de nove cabe sem rolar a 1440x900. Quem decide as colunas é a largura do conteúdo (container query): até
1040px o estado fica só com o sinal; até 860px é uma coluna, com "Esperando você" entre a Revy e a lista; até 640px a hora sobe
para a linha do nome e o sinal fica embaixo dela.

Ordem (regra pura em `equipe-lista.mjs`): a Revy em cima, fora dos grupos; depois os agentes sem grupo, sem título; depois
os grupos em ordem alfabética (pt-BR, "Trabalho" e "trabalho" são o mesmo), cada um com título (Sora 16px) e os agentes na
ordem de criação.

**Última mensagem** (`semRuido`, também pura): com "Você:" quando foi a pessoa. Texto que o servidor cortou para na última frase
inteira ou, sem uma, na última palavra inteira. Uma palavra só ("ok") ou só número não diz nada: a linha mostra o `faz` do agente
e a hora fica. Sem conversa, o `faz`, sem hora.

**Estado:** o crachá em `--warn` com o número e "Esperando você" (nome acessível "2 pedidos esperando você"), que conta as
aprovações do agente e, para o agente da esteira (o Desenvolvedor), os cards que esperam o dono; ou o ponto que pulsa e
"Trabalhando" com turno em curso (a mesma leitura da barra lateral, a cada 20 s, sem redesenhar a lista). Pedido vence. A leitura
cobre o que roda no processo do painel: as conversas, as etapas da esteira e, nos agentes que só rodam no Claude Code, as rotinas
de horário e o Telegram da Prospecção. Turno que o gateway roda sozinho (canais e rotinas dos outros agentes, a Revy incluída) e
rotina por evento não aparecem nela.

"Novo agente" fica no topo; só o dono o vê, e o colaborador vê só a Revy, sem engrenagem nem lista.

**Esperando você:** um painel neutro ao lado da Revy, com o mesmo topo; passou da janela, rola dentro. Um pedido embaixo do
outro, separados por um fio: rosto, quem pediu e há quanto tempo, o que é, os detalhes na mesma margem e os botões na largura
toda: aprovação com Aceitar, Recusar e Abrir conversa; review com "Ver review" (as decisões ficam no pop-up) e "Abrir no GitHub";
card do Desenvolvedor com "Abrir conversa" e seta. Sem pedido, o painel tem a altura da Revy e diz "Nada esperando por você.".

**Estados:** carregando, as mesmas superfícies e linhas com o conteúdo em cinza, no mesmo lugar; sem agentes, o dono vê o convite
"Criar um agente" no lugar da lista e o "Novo agente" do topo some, para não haver dois botões iguais; erro de leitura, "Não deu
para carregar a equipe." com "Tentar de novo".

O servidor junta a prévia em GET /api/agentes (`ultima: { quando, texto, minha }`), cortada em 140 caracteres e sem markdown, com uma consulta só e limite de 800ms: banco fora ou lento deixa a lista abrir igual, sem prévia.

Papel (até 20 caracteres) e Grupo (até 30, texto livre com sugestão dos grupos que já existem em um `<datalist>`) ficam logo depois de "O que ele faz" em Configurar, lado a lado, com rótulo "(opcional)" e uma dica curta. A Revy não tem Grupo.

**Novo agente (23 dez 2026).** Dois passos na mesma grade, `agente-novo.{html,js,css}`: "Personagem e trabalho" (personagem, nome, "O que ele deve fazer?") e "Contas e raciocínio" (contas, IA, esforço, "Aprende com você"). Os títulos, os campos e o botão ficam na mesma altura nos dois, com ou sem contas e em qualquer IA (há teste que mede). Os passos são livres: dá para ir ao segundo sem escrever nada, e só o Criar cobra o nome, voltando ao campo. À esquerda, a cena com o personagem grande na cor dele, o nome e as marcas das contas. Sem texto pequeno de ajuda, sem "(opcional)"; Papel e Grupo ficam só em Configurar. A Revy é sempre o agente principal e não aparece no elenco. "Modelos prontos" é texto pequeno na linha de Personagem e abre um `<dialog>` com rosto e nome: Desenvolvedor e Prospecção (só com o módulo), depois os do dia a dia e por fim os de trabalho (a ordem é `PRIMEIROS`, em `agente-form.mjs`). No computador são três colunas e os vinte cabem sem rolar; no celular, uma coluna. Aplicar por cima do que a pessoa escreveu mostra "Desfazer" por 8 segundos. As contas abrem num `<dialog>` com busca e chave; na tela ficam como etiquetas que rolam de lado, e a que o modelo pede e falta vira uma etiqueta tracejada "Conectar X". Ir a Conexões guarda o rascunho na aba. "Melhorar com IA" fica na linha de "O que ele deve fazer?", reescreve o texto no próprio campo e deixa "Desfazer" por 8 segundos; enquanto espera, o mesmo botão cancela. A IA usa a lista do seletor do chat, com o logo na cor da marca e o esforço em barras; a escolha vira a preferência da pessoa na conversa desse agente.

**Rotinas (23 dez 2026).** `rotinas.{html,js,css}`, contas em `rotinas-dia.mjs`. Uma barra só: o mês à esquerda, "Hoje ‹ ›" no meio, "Dia | Semana | Mês" à direita. Os dias ficam sempre lado a lado, de segunda a domingo, na mesma grade (`.rt-sete`); hoje é o número no disco cheio. Semana: uma coluna por dia, cartão na cor do personagem com hora, nome e rosto; acima de 6, mostra 5 e "+N mais", que abre o Dia. Dia: a faixa dos sete dias em cima e Manhã, Tarde e Noite na largura toda, com a próxima contornada e "Livre" onde não há nada. Mês: o número e os rostos de quem roda; clicar abre o Dia. O que passou vem do registro de execuções, não do horário: cartão apagado com ✓, ✕ ou !, contorno vermelho na falha. Sem hora marcada ficam embaixo, com título: "O dia todo", "Sem horário", "Quando algo acontece", "Desligadas". No celular a Semana rola de lado, aberta em hoje.

Clicar numa rotina abre a página dela (`/rotinas?id=`), no desenho de Novo agente: à esquerda a cena com a próxima vez, o personagem e "Conversar com X" (desligada, a cena fica cinza); à direita o nome com o interruptor, hora de 24 h e os sete dias em botões, o pedido e as últimas sete vezes. Mudar hora ou dia mostra a barra flutuante "Desfazer | Salvar"; o interruptor grava na hora. O pedido só muda pela conversa. Para onde vai, ações com efeito e Apagar ficam em "Detalhes". A Revy usa um cinza mais claro nesta tela (`#6A6A6A`), porque o grafite some na coluna escura.

**Pop-up da review.** O pedido de review (no "Esperando você" e no sino) tem "Ver review", que abre um `<dialog>` de até 780px (`review-popup.mjs`, estilo em `notificacoes.css`): título "Review da PR #N" em Sora, o link "Abrir a PR no GitHub" (nova aba), o corpo com as quebras (pre-wrap, até 70ch) e cada comentário numa caixa com `arquivo:linha` na monoespaçada em cima. No sino, o rodapé é uma escolha (Pedir mudanças, Aprovar a PR, Só comentar, cada uma com uma linha), nenhuma marcada: "Mandar review" só acende depois da escolha, e "Descartar review" fica em texto. Na Equipe o rodapé segue com os botões do cartão. O foco entra no texto (nunca num botão), Esc e clique fora fecham e o foco volta ao "Ver review". Pedido antigo sem o corpo mostra o aviso. Texto da review só por textContent. No cartão do "Esperando você" e no item do sino, ao lado do "Ver review", fica "Abrir no GitHub" em texto discreto (nunca botão cheio), em nova aba com `rel="noopener noreferrer"`. Todo link da PR sai de `link-pr.mjs`, montado só do repositório (`owner/repo` estrito) e do número guardados no pedido; sem os dois válidos, o link não aparece. URL vinda de texto do modelo ou da PR nunca vira link.

### Sino

Gaveta de 500px (folha inteira até 700px) com dois grupos (`notificacoes.js`, frases em `sino-itens.mjs`). **Precisa de você**: um item por coisa que espera o dono, em fundo morno, o que vence em até 1 h primeiro. Cada item tem o rosto de quem pede (cor do personagem, como na Equipe; rotina com ↻ azul; pessoa em cinza), uma frase do que aconteceu, uma linha do que fazer, no máximo uma citação curta, o detalhe longo recolhido ("Ver o e-mail inteiro") e **um** botão cheio com verbo concreto (Aprovar, Liberar, Ver review, Revisar mensagens, Abrir conversa), com recusar em texto ao lado; "vence em" à direita, em `--warn` quando falta menos de 1 h. Decidido, o item fica no lugar com o resultado (✓ em `--ok`) até a gaveta fechar. **Para saber**: linhas finas por dia, ponto aceso no que chegou desde a última abertura (vermelho em alerta) e a colheita da semana. O número do sino conta só o primeiro grupo; aviso novo sozinho acende só o ponto. O que espera uma ação de um agente entra em **Precisa de você** e conta no número: pergunta do card, plano para aprovar, PR pronta, card travado (lidos do estado do card; o card que o dono mesmo parou fica de fora) e lead que quer fechar (aviso da Prospecção); o item sai sozinho quando a ação é feita (pergunta respondida, plano aprovado, PR na main ou fechada, card retomado ou cancelado, lead atendido). O resto do agente (conferir, no ar, deploy que falhou, rotina, resposta) fica em **Para saber** com o rosto do personagem dentro do círculo, o nome do agente e a hora na meta, os avisos de antes da mesma conversa numa linha "Antes: Deploy falhou · Conferir no ar." (só o tipo de cada um; o título do card aparece uma vez, no título do item) e o link contornado ("Abrir conversa" ou "Ver no Quadro"), mais quieto que o botão cheio de Precisa de você. O push do agente tem o nome dele como título, o rosto como ícone e uma linha curta; nunca o texto da conversa. O push é uma linha tracejada no pé. Nada de nome de tool, caminho de arquivo, `@` ou data ISO na frase.

Configuração pendente (19 dez 2026): só para o dono, enquanto falta algum obrigatório do assistente (Claude, OpenCode, Composio, GitHub; o que não conta no placar de `configuracoes-modelo.mjs` fica fora), o "Precisa de você" traz o item da Revy "Termine a configuração · 1 de 4 prontos", a linha do que falta e o botão cheio **Continuar**, que abre `/configuracoes?passo=<primeiro que falta>`. Lido de `/api/configuracoes` ao abrir a página e ao voltar à aba; some sozinho quando tudo fica pronto e não aparece na própria página Configurações. O × vale até o próximo login (a versão é a `sessao`). Sem toast: o número do sino já avisa. No chat, o aviso de modelo faltando (`#agente-motivo`) é o aviso de atenção do chat (borda e fundo `--warn`, o mesmo da fala interrompida), aponta o passo da Configuração (nunca o terminal) e ganha o botão pequeno **Conectar** no fim do texto, que abre o passo do Claude onde o painel usa o Claude e, sem ele, o do DeepSeek.

### Project Form

Criar e editar projeto (`/projetos`) abre com o crachá: a pastilha grande (88px, raio 22px) com o ícone na cor do projeto, que muda enquanto a pessoa digita. Ao lado, o nome escrito direto como título (28px, sem caixa, sublinhado claro no foco) e a descrição em linha quieta. A cor sai de amostras da paleta do painel, mais o seletor do navegador. Abaixo ficam duas colunas: Instruções à esquerda, que é o que o agente lê, e uma coluna estreita (300px) com quem vê, skills e fontes. Pessoas e skills são pílulas de marcar, e a marcada fica com borda e ponto claros. Os rótulos dos campos são frases em caixa normal (13px, peso 650), não a monoespaçada maiúscula dos grupos do mapa. O Salvar fica numa barra presa ao pé do painel e diz o que faz ("Criar projeto", "Salvar alterações"). No celular as colunas empilham e a barra fica no fim do formulário, porque o trilho ocupa o rodapé.

## Do's and Don'ts

### Do:
- **Do** manter nomes acessíveis, foco visível e texto junto aos estados.
- **Do** usar apenas perfis, rotinas, skills e configurações derivados das fontes locais.
- **Do** preservar a câmera nas atualizações e respeitar movimento reduzido.

### Don't:
- **Don't** apresentar configuração como acesso verificado ou serviço saudável.
- **Don't** apresentar atividade observada como presença online.
- **Don't** incluir conversas privadas no mapa, inspector ou atividade.

### Aprende com você

No Configurar, a chave é a primeira linha de "Ajustes", com o número de anotações ao lado (link para o caderno do agente em
`/memoria`), em todo tipo de agente (o Desenvolvedor e a Prospecção também). Na
conversa, a anotação é uma linha pequena e apagada (`.cv-anotei`) no fim da mensagem, no tom das fontes; nunca um cartão.

### Melhorar com IA (Configurar)

No rótulo de "Instruções" (`melhorar-texto.mjs`), um botão em texto com o brilho. Sem nada em "O que faz" nem em "Instruções", um aviso diz o que escrever, o foco vai para "O que faz" e a IA não é chamada.
- **Janela:** abre na espera (anel, esqueleto e "Cancelar") e vira "É isso que você quer?": os dois textos como texto puro (`textContent`), as Instruções com rolagem própria, "O que mudar?" com "Gerar outra" (Enter vale), "Descartar" e "Usar este texto", a principal. Nada no texto da pessoa muda antes de ela aceitar.
- **Depois de usar:** o aviso "Texto trocado." traz "Desfazer"; se a pessoa já editou por cima, o Desfazer não apaga o que ela escreveu. O texto novo espera o Salvar.
- **Erro:** a mensagem do servidor em `role="alert"`; a sugestão que já havia continua valendo.
- **Descarte:** Cancelar, Esc ou fechar param o pedido; resposta atrasada é ignorada.

### Cadernos (Memória)

A Memória é uma estante de cadernos: o da pessoa ("Você", só quem ela é e os fatos gerais), o da Revy (preferências que valem
para todos) e um por agente com "Aprende com você" ligado, em pé atrás do caderno aberto. Agente que não anota não aparece. A capa é um link
com endereço próprio (`/memoria?agente=<id>`) e a do caderno aberto sobe. Aberto, a página da esquerda diz de quem é
(personagem, o que faz, a chave "Aprende com você") e a da direita traz as anotações em linhas pautadas.
- **Cor:** a exceção ao preto e branco. Cada personagem tem uma cor (`.cor-<personagem>`, em `cadernos.css`), só na capa e na moldura do
  caderno, escura o bastante para texto branco (4,5:1). O da pessoa é cinza. Dentro das páginas a cor volta a ser só estado. Na Equipe a mesma cor vai só no círculo do rosto.
- **Grossura:** `--folhas` (pelo CSSOM, o CSP barra `style=""`) cresce com a quantidade de anotações, até 9.
- **Movimento:** ao abrir, o personagem sai da capa e vai para a página (View Transitions); com movimento reduzido, troca direto.
- **Esquecer:** a linha some na hora e o Desfazer vale mesmo depois de trocar de caderno.

### GitHub em Configurações

Um passo, duas linhas no formato das contas do Claude (`.cx-conta-li`): "Desenvolvedor (código)" e "Agentes (ler e comentar)", cada uma com o ponto, o estado em texto e o seu botão ("Entrar no GitHub" abre o código de aparelho dentro da linha; "Conectar" abre o mesmo diálogo de Conexões no GitHub da Composio; sem a Composio, "Ligar a Composio"). O passo, o placar, o Resumo e o sino só dão o GitHub como pronto com os dois; o Resumo diz qual falta. Sem o `gh` na máquina, a linha do Desenvolvedor explica e não conta, e os agentes bastam.

### Conexões

Título "Conexões" e a linha "Conecte as ferramentas que seus agentes usam.". Em cima, "Conectados" com a contagem (uma linha por conta, como antes) e o WhatsApp pessoal ao lado; sem ele, "Conectados" ocupa a largura. Embaixo, "Apps": busca larga que filtra na hora (nome, id, frase e categoria, sem acento) e "Adicionar personalizado" (endereço de um servidor MCP; só o "+" até 760px). Abaixo da busca, uma fileira de pílulas ("Populares" e cada categoria, no idioma do painel, `aria-pressed`) que rola de lado e esmaece na borda quando passa da largura. A vista padrão é "Populares": até 12 apps escolhidos à mão (6 no celular), sem cabeçalho, para a página não passar de uma tela e meia. Uma pílula mostra todos os apps dela; a busca vale para o catálogo inteiro, com cabeçalho e contagem por categoria, e limpar volta à pílula escolhida. Categoria com menos de três apps vai para "Outros". Cada app é uma linha de 68px em duas colunas (uma até 760px): a logo da marca num quadrado branco de 40px (raio 10px) nos dois temas, nome, uma linha cinza do que faz com reticências e "+ Conectar" em pílula de contorno, que enche no hover. App já ligado diz "Conectado" com o ponto `--ok`. O GitHub é a exceção (21 dez 2026): são dois acessos à mesma conta, o do Desenvolvedor (o `gh`, código) e o dos agentes (a conta GitHub da Composio, ler e comentar), e os dois se conectam no passo GitHub de Configurações. O app GitHub não abre login: é um link para `/configuracoes#github` com o mesmo estado do passo ("Conectado" com os dois; "+ Completar" e a linha "Falta: agentes" ou "Falta: Desenvolvedor" com um só; "+ Conectar" sem nenhum). Sem resultado, a frase e "Procurar “x” no catálogo completo". "Conectar", a busca completa e o personalizado abrem `ligar-app.mjs` num `<dialog>` de 560px. O app que a Composio só liga com um app de desenvolvedor da própria pessoa (`semLogin`, ops/conexoes/composio-apps.mjs) não abre login no clique: a caixa tem uma frase só, em `--ink`, "Ver como na Composio" cheio e "Tentar mesmo assim" em texto, para quem já cadastrou o seu.

### Espera

Duas esperas, as duas em `espera.mjs` e `casca.css`, monocromáticas:
- **Tela carregando:** o esqueleto (`.osso-tela`, feito de peças `.osso-*`) dentro de uma região `.carrega` com
  `aria-busy="true"`, no formato do que vai aparecer (na Equipe, a Revy e as linhas; na Memória, o caderno e as capas). `esperarTela()` tira o
  `aria-busy` quando os dados chegam ou falham, e o conteúdo ou o erro da tela toma o lugar.
- **Ação demorada do agente (criar, salvar, apagar):** o anel (`.anel`) com a etapa que o servidor está rodando, numa região
  `.aguarde` com `role="status"`, e o formulário travado. No Novo agente ela toma o lugar do rodapé. Com
  movimento reduzido o anel para e o texto segue.

### Configurar agente (23 dez 2026)

`/agente?id=<qualquer agente>` (`agente.js`, regras `.cf-*` em `agente.css`): a mesma tela para todo agente, em três colunas.
- **Cabe na janela:** de 1181px de largura e 680 de altura para cima a página não rola. As três colunas (personagem e canais; texto; contas
  e ajustes) têm a mesma altura e terminam na mesma linha. Quem cresce são as instruções, que rolam dentro da caixa, e as linhas dos
  Ajustes; até 759px de altura as peças encolhem antes de encostar. Até 1180 é uma coluna que rola; até 760 o Salvar fica
  fixo no pé.
- **Personagem:** a cena tem a cor dele, sem contorno. "Trocar personagem" e os canais ficam nela; no computador os canais ficam sempre um
  embaixo do outro.
- **Contas:** um quadro por serviço, com o número quando há mais de uma ligada. Sem conta ligada, só o contorno; com conta que sumiu, o
  ícone de elo solto. Cabem oito casas: a última é "Conectar" ou, com serviços demais, "+N", que abre a lista toda. Na janela, nome e endereço
  de cada conta, sem duas linhas iguais.
- **Ajustes:** uma pilha de linhas que dividem a altura que sobra: "Aprende com você" com a chave, e as que abrem janela, com o resumo à
  direita: Modelo (ou Etapas no Desenvolvedor, Prospecção na de prospecção), Rotinas e Pessoas.
- **Age sozinho:** a segunda linha dos Ajustes, na mesma caixa das outras. Desligado, a dica inteira fica embaixo, em vermelho. Ligado é
  discreto: a linha encurta, e só o ícone, ela e a chave levam a cor (`--perigo*`), mais um triângulo no menu. Nada de caixa vermelha, contorno
  no personagem ou etiqueta no título.
- **Sempre deixar, do chat:** a linha seguinte, com as marcas dos serviços liberados. A janela lista cada ação com a conta embaixo e "Voltar a
  perguntar".
- **O que grava quando:** nome, papel, grupo, o que faz e instruções esperam o Salvar. Contas, chaves, personagem, modelo, etapas, rotinas e
  pessoas gravam no clique (`gravar-na-hora.mjs`): uma gravação por vez em cada chave, sempre com o último valor; se o servidor recusar, a
  tela volta e o aviso diz por quê. O texto por salvar nunca se perde nisso, e sair com ele pergunta. A Prospecção tem o Salvar dela na janela.
- **Janelas** (`agente-janelas.mjs`): Esc e clique fora fecham, o foco volta ao botão que abriu, o conteúdo rola dentro.
- **Medida:** mexeu no tamanho de algo, rode `agente-varredura.test.mjs`; com `VARREDURA=completa` ela passa por 25 larguras de 320 a 2560.

### Onde falar com o agente (Configurar)

Os botões na cena do personagem repetem o selo de cada canal, e cada um abre o seu painel numa janela, montada por `canais.mjs` e estilizada em
`canais.css`. O painel do Telegram é um componente só (`telegram-conexao.mjs`), igual para todo agente; todo agente comum (a Revy incluída)
tem também o painel do segundo canal, um número de chip por agente. Agente de esteira ou de prospecção tem só o Telegram. Chip que já atende outro agente é desconectado na hora, e o
painel diz com quem ele está ("Conectar outro chip"). A casca de painel e as peças comuns (selo, espera, copiar, diálogo de desconectar) ficam em `canal-painel.mjs`. Cada painel tem
o mesmo esqueleto: pastilha da marca, nome, selo de estado (ponto colorido + texto, nunca só cor) e um corpo que responde de relance
"está ligado, em qual bot ou número, o que faço agora". Uma ação principal por estado (botão cheio); o resto é discreto (secundário
ou texto, e "Desconectar" em texto vermelho com confirmação).
- **Passos**: o fluxo longo (BotFather, número e aviso do chip, andamento, QR) troca o corpo do painel inteiro, e o foco vai para o título
  do passo novo. O andamento do segundo canal usa o anel de `espera.mjs` na etapa atual e `aria-live`; ao voltar à página, a tela retoma pelo
  servidor. O que a pessoa digitou (número, token) não se perde quando um erro volta ao mesmo passo.
- **QR**: sempre em fundo branco com respiro, nos dois temas. O do segundo canal (lido por outro celular) é grande (236px) com as três instruções ao lado. O do Telegram
  (124px) some no celular, onde não dá para ler a própria tela, e fica o botão "Abrir no Telegram".
- **Responsivo**: o desenho de dentro do painel segue a largura do painel (container query).
- **Painel escondido**: se o servidor diz que um canal não existe nesta instalação (409/404), o botão dele some e o outro ocupa a largura. As
  âncoras `#telegram` e a do outro canal na URL abrem a janela dele.
- **Texto**: nada de "módulo", "plugin", "gateway" ou ".env" na tela; erro diz o que fazer, e 429 mostra a frase do servidor. O nome
  do agente entra sem supor gênero ("Finanças ganha um bot próprio", nunca "um bot só dela").
- **Telegram sem a conta do dono**: ao conectar o bot de qualquer agente, se o dono ainda não ligou a conta dele, o painel já abre o
  "Agora diga quem é você" (link e QR do próprio bot, esperando o Começar).
- **Configurações**: o passo Telegram do assistente usa o mesmo componente, sem vidro, sem marca e sem o nome do painel (o passo já tem o
  título; o ponto do passo na lista já diz o estado). Sem bot, o passo já abre no BotFather, e o token colado inteiro conecta sozinho.

### Configurar da Prospecção

Em `/agente?id=<prospecção>`, a casa "Prospecção" abre uma janela larga com quatro linhas (WhatsApp, Envio, Nichos, Preços), rótulo de 150px à esquerda e conteúdo à direita (uma coluna abaixo de 760px), e o Avançado fechado no fim (`prospeccao-config.mjs`, regras `.pc-*` em `agente.css`).
- **Envio**: a chave grande liga e pausa as conversas novas na hora (rota própria); o ritmo (por dia, horário, dias) e a chave "Aprovar cada mensagem antes de sair" vão no Salvar da janela. Tipos misturados deixam a chave com a bola no meio e a frase manda ao Avançado.
- **Nichos**: só os do WhatsApp; selo com ponto e texto (Ativo em `--ok`, Esperando aprovação em `--warn`, Pausado cinza). Nicho novo e textos das mensagens são pela conversa, nunca formulário aqui.
- **Preços**: degraus em tons de cinza, do mais alto (tinta) ao piso (linha forte); "edite aqui" abre os campos na própria linha.
- **Avançado**: grupos em duas colunas, borda fina e raio de 10px; listas e print têm botão ou chave própria, o resto vai no Salvar da janela.

### Propostas da Prospecção no chat

Texto fixo e nicho novo que o agente de Prospecção propõe são decididos no chat dele, não no sino (`prospeccao-proposta.mjs`,
regras `.cv-prop*` em `conversa.css`). O cartão é da família do cartão de skill: superfície, linha forte, raio 14px, até 72ch.
- **Ordem:** linha de estado (ponto `--warn` com "Vendas propôs. Só vale quando você aprovar."), título ("Novo texto: abertura",
  "Novo nicho: Pet shop", Manrope 15px peso 650), a versão nova e as ações Aprovar (cheio), Recusar e Ajustar (contorno).
- **Texto:** a versão nova é prosa (Manrope 13.5px, pre-wrap) num poço `--raised` de até 320px que rola por dentro: roteiro de 10 mil
  caracteres não estica a conversa. "Ver o atual" é um `details` recolhido, com o atual em borda tracejada e texto apagado.
- **Nicho:** as linhas Buscas, Cidades, Entra, Corta, Persona e Molde, como no sino antigo.
- **Onde:** a proposta da conversa aberta vem depois da última resposta; a de outra conversa, de rotina ou sem rodada fica num bloco
  no topo ("Uma proposta espera você"), separado das mensagens por uma linha fina, até ser decidida.
- **Depois:** decidido, o cartão vira uma linha ("Aprovado: o texto abertura já vale.", com o ✓ em `--ok`; recusado em cinza).
  Ajustar não decide: o cartão vira uma linha com "Reabrir", a caixa de mensagem ganha o foco e o começo "Ajuste no texto abertura: ".
- **Sino:** um item ("Vendas propôs um texto novo para a primeira mensagem.") com "Abrir conversa"; some quando a
  proposta é decidida. O mesmo aviso vai ao Telegram do dono, uma vez por proposta. As mensagens em ensaio viram um item só, e o pop-up
  dele marca uma por uma: "Mandar N" aprova as marcadas e recusa as outras.
- Tudo da proposta entra por textContent.

### Trabalho da Prospecção no chat

O que o agente de Prospecção fez, no topo do chat dele, logo abaixo da cabeça do agente (`prospeccao-trabalho.mjs`, regras `.tb-*`
em `prospeccao-trabalho.css`). Da família da peça Passos: painel `--raised`, raio 12px, 13px.
- **Fechado:** uma linha de 48px: "Trabalho", o resumo de hoje ("Hoje: 23 aberturas, 4 responderam, 1 passou para você") e "Ver".
- **Aberto:** um bloco por dia, o mais velho em cima e hoje embaixo; dia passado sem nada não aparece. O topo do bloco (gruda ao
  rolar) leva o nome do dia e o resumo dele; cada linha, a hora em JetBrains Mono 12px e a frase em primeira pessoa ("Mandei a
  abertura para Clínica X", "Clínica X respondeu: “...”"). O nome do lead é link sublinhado para o card dele no Quadro. A lista rola
  por dentro (até 360px) e segue o fim enquanto a pessoa não sobe nela. Esc fecha e devolve o foco.
- **Sinal:** ponto `--warn` quando passou para o dono, `--error` quando não saiu ou falhou, frase apagada na fila parada; o nome do
  sinal vai escondido para leitor de tela. Sem cor sozinha: a frase diz o que houve.
- **Ao vivo:** relê a cada 20 s com a aba visível e na volta à aba. Não avisa nada: o que pede o dono segue no sino e no Telegram.
- Nome do lead e prévia da mensagem dele entram por textContent; telefone não chega à tela.

## Cor nos Ajustes (23 dez 2026)

O dono pediu um pouco de cor onde estava tudo preto e branco. Em `/ajustes` (`site/publico/ajustes.css`) a cor é pouca e sempre ao lado de um nome: um tom por aba e por linha no ícone (`--t-*`, escuros no claro e claros no escuro), o rosto do agente na cor dele, a marca do serviço nas cores oficiais e o estado em verde, âmbar ou vermelho. Texto e botões continuam neutros; cor nunca é o único sinal.

## Monitor (25 dez 2026)

`/monitor`, só do dono, é o último item do menu da pessoa (`#eu-menu`), acima de Sair. O dono aprovou a versão "a resposta primeiro" e pediu um lugar para os erros. Consumo, Saúde e Atividade vieram de Ajustes sem mudar; o endereço antigo (`/ajustes#monitor/saude`) leva para cá. Arquivos: `monitor.js` (abas, filtros e endereço), `monitor-geral.mjs`, `monitor-erros.mjs`, `monitor-passos.mjs`, `monitor-estado.mjs`, `monitor-grafico.mjs` e as contas e frases em `monitor-dados.mjs`.

- **Ordem da leitura:** uma frase diz se está tudo certo ou quantas respostas falharam e em que dia; depois os quatro números; depois o gráfico ao lado do que falhou; embaixo agentes, ferramentas, rotinas e a fábrica. Sem texto explicando título.
- **Os quatro cartões trocam o gráfico** e o "Por agente". O escolhido leva contorno de 2px na cor do texto. Sem preço em nenhuma resposta, Gastos vira Tokens.
- **Um eixo por gráfico.** Colunas de até 24px com a ponta arredondada; o tempo é linha. Duas séries levam legenda, uma não. "Tabela" mostra os mesmos números. A dica aparece no mouse e no foco, ao lado da coluna e dentro do cartão, nunca sobre os números de cima.
- **Cor de dado:** um azul (`--mo-dado`, `#257de0` no claro e `#338ced` no escuro) e o erro (`--mo-erro`). No escuro o erro da coluna é `#E5605E`: o `--error` de lá é claro demais para área cheia. Os dois pares passaram no teste de daltonismo e contraste; texto continua nas cores de texto.
- **Falha nunca é só vermelho:** a rotina que falhou leva um ×, o passo leva a palavra "falhou", a frase do alto leva o ícone.
- **Erros:** uma linha por coisa que falha, com o rosto, onde foi, o motivo em português comum, quando, quantas vezes, "Ver os passos" e no máximo um botão que resolve. O servidor diz qual (`resolver`); a tela nunca reenvia mensagem.
- **Sem banco de dados não há zeros:** a Visão geral diz por que não há números e leva aos Erros, que mostram só rotinas e sistema e avisam o que falta.
- **A comparação do cartão nunca promete um período inteiro:** hoje ainda não acabou, e os dois trechos param na mesma hora.
- **Tudo alinhado, e medido:** uma borda esquerda e uma direita para título, abas, filtros e cartões; uma margem de dentro (`--mo-p`, 20px, 16px no celular) nas cinco abas; o título de todo cartão na mesma linha de base. O gráfico e a fileira de baixo dividem uma grade de três colunas. Erros é uma grade só, com as linhas em `subgrid`: "Ver os passos" e o botão que resolve têm cada um a sua coluna, e a que falta fica vazia. O teste "tudo alinhado" mede as caixas com meio pixel de folga; elemento novo entra nele.
- **As quebras medem a página (`@container monitor`)**, porque a barra lateral recolhe. Abaixo de 860px os cartões empilham; abaixo de 640px os quatro números viram dois a dois.
- Título de conversa, nome de rotina e texto de erro entram como texto.
