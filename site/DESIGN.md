---
name: revyagent
description: Atlas noturno do agente e da organização do escritório.
colors:
  bg: "#090d17"
  surface: "#101624"
  raised: "#171f31"
  line: "#263047"
  ink: "#edf1fc"
  muted: "#a0acc6"
  azul: "#3b82ff"
  acao: "#2563eb"
  claro: "#7aa9ff"
  gelo: "#dce8ff"
  cyan: "#69d5e5"
  green: "#87d8b5"
  amber: "#efc17b"
  red: "#ff98a8"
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

# Design System: revyagent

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

### Primary
- **Azul revy**, em quatro papéis:
  - **Azul** (`#3b82ff`): marca, agente no mapa e halo. Nunca leva texto branco por cima (3.6:1).
  - **Ação** (`#2563eb`): fundo de botão e ação principal, sempre com texto branco (5.2:1).
  - **Claro** (`#7aa9ff`): texto e links de destaque, pessoas, borda de selecionado, hover de linha.
  - **Gelo** (`#dce8ff`): item aceso do trilho (texto na cor da noite), foco do teclado e seleção de texto.

### Secondary
- **Ciano de fontes:** fontes e ícones de traço.
- **Verde de repertório:** skills e resultado entregue.
- **Âmbar de rotinas:** crons e atenção.

### Tertiary
- **Rosa de falha:** falha registrada, acompanhada de texto.

### Neutral
- **Noite:** fundo geral.
- **Superfície e superfície elevada:** vidro dos painéis e controles.
- **Linha:** limites entre áreas e separadores de lista.
- **Tinta e texto secundário:** hierarquia de leitura.

**The Evidence Rule.** Cor representa categoria ou registro disponível; configuração não comprova saúde do serviço, e último registro não comprova presença online.

## Typography

Manrope variável é servida localmente em `fonts/manrope.ttf`, com licença OFL em `fonts/OFL.txt`; fallback sans-serif. Não há dependência de CDN.

Três tamanhos: título de painel e de página (17px, peso 650), nomes e controles (13px), descrições e metadados (12px). A hierarquia dentro de um painel vem do peso e da troca de família, não de mais tamanhos. Rótulos de grupo, vistas do mapa, etiquetas de estado e a hora da leitura usam a monoespaçada do sistema em (12px), maiúsculas com espaçamento largo nos rótulos. No canvas, nomes de pessoas e fontes usam Manrope; skills e crons, a monoespaçada; o tamanho acompanha a câmera.

## Layout

O mapa ocupa a janela inteira. Por cima dele: trilho de seções fixo à esquerda (76px, afastado 12px das bordas), barra do mapa no topo (vistas, busca, nomes, movimento, hora da leitura, Atualizar), painel da seção à direita (390px) e ficha do nó no canto inferior esquerdo (330px). Com o painel aberto, o centro do mapa desliza para a esquerda para o grafo não ficar atrás dele.

Seções do trilho, nesta ordem: Mapa, Saúde, Consumo, Pessoas, Rotinas, Skills, Conexões, Erros, Atividade; depois Conversa, WhatsApp e Sair. Abrir Pessoas, Rotinas, Skills ou Conexões acende só aquele tipo no mapa.

Conversa, WhatsApp e o editor de skill usam a mesma casca: trilho, malha de hexágonos e painéis de vidro com intervalo de (12px), ocupando a altura da janela.

Até (760px) o trilho vira faixa horizontal no rodapé, com o item aceso primeiro; o painel da seção vira folha inferior (58vh) e o mapa sobe para continuar visível; nas outras páginas os painéis empilham e a página rola.

## Elevation & Depth

Não há box-shadow em painéis. Vidro (superfície a 82% com desfoque de fundo de 14px e linha fina) separa os painéis do mapa. No mapa, brilhos radiais aditivos ficam sob o agente, as pessoas e as fontes; o agente tem um halo azul que respira devagar. Ligações têm baixa opacidade para deixar nomes e entidades em primeiro plano.

## Shapes

Raios: (8px) em controles, (10px) em campos de mensagem, (14px) em painéis, trilho e ficha. Pessoas são círculos com a inicial, skills losangos, crons um anel com ponto, fontes hexágonos com a marca dentro, o agente um hexágono maior em contorno. Fonte não configurada recebe contorno e ligação tracejados e perde saturação.

Serviços externos usam a marca preenchida, na cor da marca, dentro de uma pastilha nas listas (32px, raio 8px) e dentro do hexágono no mapa. Marca preta recebe fundo claro na cor da tinta. O timesheet é o VOID e usa o ícone do próprio app (`marcas/void.png`). A fonte Modelo usa a marca de quem fez o modelo principal (DeepSeek para `opencode-go/deepseek-…`); sem marca conhecida, cai na do provedor. Pasta da empresa é interna e fica com o ícone de traço em ciano. Os desenhos ficam em `MARCAS`, em `galaxia.mjs` (que hoje guarda só ícones e marcas), separados de `ICONES`; no canvas eles são lidos elemento a elemento, porque a CSP barra imagem em `data:`.

A marca é o logo "Facetas": um losango em quatro triângulos separados por um vão em cruz, com a faceta de cima à direita acesa em azul e as outras na cor da tinta. O favicon e os ícones põem o símbolo sobre fundo `#0c1220`; no trilho ele aparece sem fundo (`marca.svg`, 32px). Na página de entrar o losango grande nomeia as facetas: timesheet, documentos, e-mail e a resposta do agente. O agente no mapa continua só o hexágono com halo, sem logo.

## Components

### Navigation

O trilho é um arquivo só (`trilho.html`), encaixado pelo servidor nas quatro páginas, que acende o item da página pedida. Cada item tem ícone de traço e nome. Na home os itens de seção abrem o painel sem sair da página; nas outras páginas são links para a home com a seção no endereço (`/#skills`). Saúde mostra um ponto na cor do estado geral e Erros a contagem da semana.

### Buttons

Controles escuros, borda fina e foco gelo externo (2px). Ação principal na cor de ação com texto branco. Seletores (vistas do mapa, Markdown / Alterações / Editar) são segmentos em monoespaçada maiúscula, com o ativo na cor de ação. Texto e `aria-pressed` ou `aria-current` acompanham a seleção.

### Map and Node Card

Canvas 2D em `mapa.mjs`. Quatro vistas dos mesmos nós reais: Órbitas (um anel por tipo, crons perto da pessoa dona), Constelações (pessoas com seus crons, skills em cacho, fontes em volta do agente), Roda (todos num círculo, ligações curvas pelo meio) e Esfera (projeção que gira devagar). As ligações são só as que o estado sustenta: pessoa e fonte ao agente, cron à pessoa, pessoa à fonte configurada, skill ao agente; não há vínculo registrado entre skill e pessoa.

Movimento: na troca de vista cada nó viaja ao lugar novo em (950ms), com saída escalonada em (300ms); tracinhos brancos correm pelas ligações configuradas; hover apaga o resto para perto de zero e deixa o nó e os vizinhos; clique isola, abre as ligações em linha forte e a câmera voa até o nó. Arraste move, roda aproxima no cursor. Os nós persistem entre leituras, então a leitura a cada 5 s não reinicia nada; evento novo entre duas leituras faz o nó pulsar uma vez. As constantes ficam no bloco `T`, no topo do arquivo.

A ficha do nó repete os campos de antes do inspector e explicita dados sem medição. Cada nó tem um botão dentro do `<canvas>`, com nome, tipo e estado: Tab passa por eles, o nó em foco ganha um anel gelo e Enter abre a ficha. As listas das seções e a busca (`/`) chegam aos mesmos itens; teclas 1 a 4 trocam a vista e Esc limpa.

Movimento reduzido elimina interpolação, deriva, tracinhos e giro; o botão de movimento fica desligado.

### Health

Seção do trilho, lida pelo dono: o resumo no cabeçalho, na cor do estado, e até quatro itens com ponto, nome e frase em linguagem comum, sem termo técnico. Verde, âmbar e rosa marcam ok, atenção e problema; "sem informação" fica em texto secundário. WhatsApp com problema traz o link para a tela de conexão.

### Consumption

Seção do trilho. O cabeçalho diz o total estimado do dia, ou em rosa quem atingiu o teto. Dois grupos: cada provedor com pastilha da marca, papel em etiqueta, modelo, saldo ou o motivo de não haver saldo e a hora da medição; cada pessoa com valor sobre o teto, medidor (5px) e contagens. O medidor é verde, âmbar a partir de 80% e rosa quando bloqueia. A seção some do trilho quando o estado não traz consumo.

### Operational Lists and Activity

Listas com separadores finos, descrição secundária e etiqueta de estado. Clicar numa linha seleciona o nó no mapa; passar por ela destaca o nó. Com uma pessoa escolhida, Rotinas, Erros e Atividade filtram por ela. Estados vazios, erro de leitura e última leitura disponível são explícitos.

### Conversation History, Typing and Proposals

A página Conversa tem o histórico à esquerda em painel próprio (232px): título da primeira mensagem, hora e contagem, conversa ativa destacada, apagar por item e limpar o resto. Até (760px) o histórico vira faixa acima do chat. Enquanto o agente responde, uma bolha com três pontos azul-claros em cascata ocupa o lugar da resposta; movimento reduzido mostra os pontos parados. Propostas pendentes abrem num popover de vidro a partir do botão no cabeçalho do chat, com a contagem em âmbar.

### Project Form

Criar e editar projeto (`/projetos`) abre com o crachá: a pastilha grande (88px, raio 22px) com o ícone na cor do projeto, que muda enquanto a pessoa digita. Ao lado, o nome escrito direto como título (28px, sem caixa, sublinhado azul-claro no foco) e a descrição em linha quieta. A cor sai de amostras da paleta do painel, mais o seletor do navegador. Abaixo ficam duas colunas: Instruções à esquerda, que é o que o agente lê, e uma coluna estreita (300px) com quem vê, obra, skills e fontes. Pessoas e skills são pílulas de marcar, e a marcada fica com borda e ponto azul-claros. Os rótulos dos campos são frases em caixa normal (13px, peso 650), não a monoespaçada maiúscula dos grupos do mapa. O Salvar fica numa barra presa ao pé do painel e diz o que faz ("Criar projeto", "Salvar alterações"). No celular as colunas empilham e a barra fica no fim do formulário, porque o trilho ocupa o rodapé.

## Do's and Don'ts

### Do:
- **Do** manter nomes acessíveis, foco visível e texto junto aos estados.
- **Do** usar apenas perfis, rotinas, skills e configurações derivados das fontes locais.
- **Do** preservar a câmera nas atualizações e respeitar movimento reduzido.

### Don't:
- **Don't** apresentar configuração como acesso verificado ou serviço saudável.
- **Don't** apresentar atividade observada como presença online.
- **Don't** incluir conversas privadas no mapa, inspector ou atividade.
