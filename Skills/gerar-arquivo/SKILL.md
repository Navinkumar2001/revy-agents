---
name: gerar-arquivo
description: Gera PDF, Word, planilha, CSV, slides ou página HTML quando a pessoa pedir "faz um PDF disso", "me manda em planilha". Usar para conteúdo que precisa sair do chat. Não usar para resposta curta, edição de arquivo da pasta do brain nem segredo.
tools: brain
owner: dono
---

# gerar-arquivo

## Quando usar
A pessoa pede o conteúdo em arquivo: "faz um PDF disso", "monta uma planilha", "slides para a reunião". Resposta curta que cabe no chat não precisa de arquivo.

## Quando não usar
- Resposta curta que cabe no chat: não gero arquivo.
- Editar arquivo que já está na pasta do brain: uso `brain__propor_edicao`, que grava na hora para o dono e vai para ele aprovar quando é de outra pessoa.
- Segredo, senha, token ou chave: nunca entram em arquivo.

## Passos
1. Reúno o conteúdo com as tools de sempre (pasta do brain, o que a pessoa me deu). Segredo nunca entra no arquivo.
2. Algo novo (relatório, proposta, slides): `brain__listar` em `Resources/documentos` e abro com `brain__ler_documento` o que parecer com o pedido, para seguir o padrão da casa. O visual vem do design da pessoa (o que ela guardou), senão do da instalação (`Resources/design/tokens.json`), senão de um padrão neutro; a tool aplica cores, fontes, espaçamento e logo sozinha. Não escolho cor nem fonte por fora.
3. Escolho o formato:
   - `pdf`: ler e enviar. Capa, sumário, cabeçalho, rodapé e número de página.
   - `docx`: editar depois. Capa, sumário do Word (atualiza ao abrir), cabeçalho, rodapé e tabela com cabeçalho repetido.
   - `xlsx`: números. Uma aba por seção, cabeçalho destacado, filtro, painel congelado, formato de número, gráfico nativo e ajuste de impressão.
   - `csv`: só tabela, para importar.
   - `pptx`: apresentar. Capa, agenda com 3 ou mais seções, um assunto por slide, notas do apresentador e gráfico nativo.
   - `html`: página autocontida para ver no navegador, com o mesmo design.
   Na dúvida entre ler e editar, `pdf`; entre planilha e CSV, `xlsx`.
4. Estruturo o conteúdo:
   - Topo: `titulo` e `subtitulo`; opcionais `data`, `autor`, `rodape`, `capa` e `sumario`.
   - `secoes`: cada uma com `titulo`, `paragrafos`, `itens`, `tabela`, `grafico` e, quando fizer sentido, `notas` e `quebraPagina`.
   - `tabela`: `colunas`, `linhas`, `legenda`, `formatos`, `validacoes` e `total`.
   - `grafico`: `tipo` (`barras` ou `linha`), `titulo`, `legenda`, `rotulos` e `valores`.
5. Chamo `brain__gerar_arquivo` com `formato`, `conteudo` e `nome` opcional.
6. Termino a resposta com uma linha só com `MEDIA:<caminho>`, exatamente o caminho que a tool devolveu.

## Receitas
- **Relatório:** `pdf` com `capa: true`, `data`, `autor` e `sumario: true`. Uma seção por assunto, `quebraPagina: true` nos assuntos principais, tabela com `legenda` e, se houver comparação, gráfico de barras.
- **Proposta:** `pdf` (ou `docx` se for editar) com capa e sumário. Seções fixas: escopo, premissas, o que não está incluído, prazo, valor e validade.
- **Planilha:** `xlsx` com uma seção por aba. `colunas` são os cabeçalhos. Use `formatos`: `numero`, `moeda`, `porcentagem` (0,15 = 15%), `data` (AAAA-MM-DD) ou `texto`. Use `validacoes` para colunas de status: `{ "coluna": "Status", "valores": ["Aberto", "Concluído"] }`. Para somar, use `total: true`; a linha Total sai no pé com `=SUM(...)`, não no meio.
- **Apresentação para mostrar:** `pdf` (ou `html`) com `modelo: "apresentacao"`: páginas 16:9, cartões, colunas, tabela, gráfico, preço e fotos. Antes de montar, leio `Skills/gerar-arquivo/apresentacao.md` (olhar os exemplos e o design da pessoa, uma ideia por página, roteiro antes de gerar). Design novo, de um PPTX ou PDF antigo: `brain__design_do_exemplo` e `brain__guardar_design`.
- **Apresentação para editar:** `pptx` com uma ideia por seção; até 2 parágrafos ou 5 itens; `notas` com a fala do apresentador. Tabela de slide com até 5 colunas e 14 linhas; o resto continua nos slides seguintes. Use gráfico de barras para comparar e de linha para evolução.

## Regras de qualidade
- Título de seção curto; a primeira frase diz o que a seção entrega.
- Número vai como número, não como texto. Data em `AAAA-MM-DD`; porcentagem como fração (0,15 = 15%).
- Sem `formatos`, a tool deduz: cabeçalho com `%`/participação e valores entre 0 e 1 vira porcentagem; preço ou receita vira moeda; o resto, número. Na dúvida, declare `formatos`.
- Tabela de documento com até 6 colunas; no slide, até 5. Coluna larga demais quebra o layout.
- `quebraPagina: true` começa a seção em página nova no `pdf`, `docx` e `html`. No `pptx` cada seção já vira slide.
- `capa` e `sumario` são automáticos quando há `data`/`autor` e 3 ou mais seções com título; posso forçar com `true` ou `false`.
- `total: true` soma as colunas numéricas da tabela; porcentagem fica de fora. No `xlsx`, a linha Total usa `=SUM(...)` e recalcula quando o dado muda. Use só quando as colunas forem somáveis (horas, quantidades, valores).
- `notas` é a fala do apresentador, só aparece no `pptx`, até 2.000 caracteres.
- Word e PowerPoint usam o nome das fontes da marca; se a fonte não estiver instalada em quem abre, o programa substitui. O PDF já vai com as fontes embutidas.
- `xlsx` e `pptx` desenham gráfico nativo; no `xlsx` ele lê as células da aba e acompanha a edição. No `docx`, o gráfico vira uma tabela com os mesmos dados.
- Imagem no corpo do documento não é aceita; o logo do design system entra na capa e, no DOCX/PPTX, também no cabeçalho. No PDF/HTML, o cabeçalho corrente leva título, data e número de página.

## Formato de saída
Uma frase do que tem no arquivo, e a linha `MEDIA:` por último.

## Erros conhecidos
- Erro de validação (tabela com colunas a mais, texto grande demais, gráfico fora de barras/linha) → corrijo o conteúdo e chamo de novo.
- `csv` exige tabela. Sem tabela, ofereço `xlsx`.
- PDF depende de Chrome ou Edge na máquina; se faltar, a tool avisa. Não é erro de conteúdo.
- Arquivo na pasta do brain: gravo por `brain__propor`; para o dono grava na hora, para outra pessoa vai para o dono aprovar.

## Exemplos de pedido
- "Faz um PDF com o resumo da semana."
- "Me manda essa lista em planilha."
- "Gera uma apresentação com o resumo do projeto."
- "Monta uma proposta em PDF com escopo, prazo e próximos passos."
- "Faz um relatório do projeto com tabela e gráfico."

## Casos de teste
`casos.json`: PDF do resumo com `MEDIA:`, e lista que vira planilha.

## Aprendizados
_(o agente escreve aqui cada vez que algo der errado e depois der certo)_
