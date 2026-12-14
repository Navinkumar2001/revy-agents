# apresentacao

Apresentação, proposta ou plano para mostrar a alguém: `formato: "pdf"` (ou `html`) com `modelo: "apresentacao"`. Sai em páginas 16:9, com o design da pessoa que pediu. Se ela quer editar depois, `pptx`: o mesmo conteúdo, no gerador de slides.

## Antes de montar
1. `brain__design_do_exemplo` sem caminho: mostra o design em uso e os exemplos guardados. Se for o padrão do sistema e a pessoa nunca guardou o dela, ofereço guardar um (abaixo) antes de gerar.
2. Olho os exemplos dela: `brain__ler_documento` em `arquivos/exemplos/<nome>` (ou no anexo `arquivos/recebido-...`). Pego o tom, a ordem das páginas e o tamanho do texto. Não copio número nem frase de outro cliente.
3. Se faltar o que dizer, pergunto só o que falta: para quem é, o que a pessoa quer que decidam, quanto tempo tem para apresentar.
4. Mostro o roteiro página a página (uma linha por página: o título que a página afirma e a peça usada) e espero o ok antes de gerar.

## Design da pessoa
A tool aplica as cores, as fontes e o logo sozinha. A ordem é: o design que a pessoa guardou, o da instalação, um padrão neutro. Não escolho cor nem fonte por fora.
Para guardar o design dela:
- PPTX antigo: `brain__design_do_exemplo` com o caminho lê o tema de verdade (cores e fontes do arquivo, o logo se for óbvio). Não preciso "ver" a imagem.
- PDF ou imagem: as cores não saem com segurança. Pergunto a cor principal, a de destaque e a fonte; não invento. O logo, se ela mandar, é a imagem em `arquivos/`.
- `brain__guardar_design` sem `confirmado` devolve o resumo. Mostro à pessoa, em palavras, e só depois do "sim" chamo de novo com os mesmos argumentos e `confirmado: true`. Se ela corrigir uma cor ou fonte, passo a correção em `cores` ou `fontes` e mostro de novo.

## A página
Cada seção vira uma página com **uma ideia**. O `titulo` é a frase que a página afirma ("Cinco dias úteis, do material ao relatório."), não o nome do assunto. Uma palavra entre asteriscos sai em itálico de título: `"linha a *linha*"`. O `rotulo` é o assunto em 1 a 3 palavras ("Objetivo", "Investimento"). No parágrafo, `**trecho**` sai em negrito. Duas ideias: duas páginas.

Cada página leva no máximo **um bloco**, mais até 2 parágrafos (até 3 se não houver bloco) e até 8 itens (até 4 com bloco):
- `numeros`: até 4 cartões `{ valor, rotulo, detalhe, destaque }`. O `valor` é curto ("R$ 12 bi", "200+"); `destaque: true` em um só.
- `colunas`: até 5 `{ rotulo, titulo, texto }`, para etapas e fases ("Dia 1", "Vazio").
- `pares`: até 8 `{ termo, texto }`, para entregáveis e escopo. O título fica à esquerda e a lista à direita.
- `tabela`: a de sempre, mais `destaques` (número das linhas de subtotal, começando em 0), `resultado: true` (a última linha sai na faixa escura) e `nota` (premissas). Tabela longa continua sozinha nas páginas seguintes.
- `grafico`: o de sempre.
- `preco`: `{ linhas: [{ rotulo, valor }], total: { rotulo, valor }, nota }`, com o total grande.

## Fotos
Peças de imagem, uma por página, no lugar de um bloco. O `arquivo` é o caminho na pasta do brain, como o `brain__listar` mostra (png, jpg, jpeg ou webp):
- `foto: { arquivo, legenda }`: foto inteira, com `titulo` e `rotulo` sobre ela. Abre uma parte ou mostra o lugar. Não leva parágrafo, item nem conclusão.
- `fotoLado: { arquivo, legenda, lado }`: foto de um lado (`"esquerda"` ou `"direita"`) e texto do outro. Até 2 parágrafos de 400 caracteres e 3 itens; sem conclusão.
- `mosaico: [{ arquivo, legenda }]`: de 2 a 4 fotos sob o título, para várias vistas. Até 1 parágrafo e `conclusao`; sem itens.

Foto que a pessoa mandou no chat: uso o caminho `arquivos/...` do aviso do anexo. As outras, só as que o índice da pasta mostra; não invento caminho nem foto. Sem foto, monto a página com outra peça e aviso na resposta. Se a tool disser que não achou a imagem, tento outro nome do índice ou troco a peça; à pessoa digo só "não encontrei essa foto", sem caminho nem nome de arquivo. Uma foto por ideia: no máximo 1 foto inteira a cada 3 páginas, sempre com `legenda` curta. Foto que a pessoa mandou no chat fica em `arquivos/` e não entra: a foto da página vem da pasta do brain.
Fora do PDF e do HTML (Word, planilha, slides) a foto vira só a linha "Imagem: legenda".

`conclusao` é a faixa escura no pé da página: a frase que a página prova. `escuro: true` pinta a página com a cor principal (use no preço e em uma ou duas viradas). `tipo: "divisoria"` é uma página escura só com `titulo`, para abrir uma parte.

## Capa e fim
Topo do conteúdo: `rotulo` ("Proposta comercial · Consultoria"), `titulo`, `subtitulo` (para quem), `data`, `detalhes` (até 4 `{ rotulo, texto }`, como "Para" e "Versão") e `rodape` (sai em todas as páginas; sem ele, sai o nome guardado no design e o começo do rótulo). `encerramento: { titulo, nome, linhas }` fecha com a frase final e o contato de quem assina.

## Ordem de uma proposta
Capa; quem somos; objetivo; o que entregamos (`pares`); como trabalhamos (`colunas`); o que precisamos (`itens`); repertório (`numeros` ou `tabela`); investimento (`preco`, `escuro`); encerramento. Valor e prazo só com a pessoa.

## Regras
- Não invento número, nome, data nem foto. Dado que falta: pergunto, ou deixo a página de fora e aviso.
- Valor grande vai como texto curto: "R$ 336,6 mi", não 336600000.
- Depois de gerar, guardo o que a pessoa corrigir (tom, ordem, cor, o que cortou) com `brain__propor`, no formato de aprendizado de sempre, para a próxima apresentação já sair assim.

## Erros
"um bloco só", "até N por página", "foto inteira leva só" ou "divisória leva só": divido a seção em duas páginas e chamo de novo. "as cores não ficam legíveis": peço outra cor mais escura (principal) ou mais clara (destaque).
