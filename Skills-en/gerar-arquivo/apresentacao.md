# apresentacao

Presentation, proposal or plan to show someone: `formato: "pdf"` (or `html`) with `modelo: "apresentacao"`. It comes out as 16:9 pages, in the design of the person who asked. If they want to edit it later, `pptx`: the same content, in the slide generator.

## Before putting it together
1. `brain__design_do_exemplo` with no path: shows the design in use and the saved examples. If it is the system default and the person never saved their own, I offer to save one (below) before making it.
2. I look at their examples: `brain__ler_documento` on `arquivos/exemplos/<name>` (or on the attachment `arquivos/recebido-...`). I take the tone, the order of the pages and the length of the text. I do not copy numbers or sentences from another client.
3. If I lack something to say, I ask only for what is missing: who it is for, what the person wants them to decide, how long they have to present.
4. I show the outline page by page (one line per page: the title the page states and the block used) and wait for the ok before making it.

## The person's design
The tool applies the colors, fonts and logo by itself. The order is: the design the person saved, the installation's, a neutral default. I do not choose colors or fonts separately.
To save the person's design:
- Old PPTX: `brain__design_do_exemplo` with the path reads the real theme (colors and fonts in the file, the logo if obvious). I do not need to "see" the image.
- PDF or image: the colors can't be read reliably. I ask for the main color, the accent and the font; I do not make them up. The logo, if they send it, is the image in `arquivos/`.
- `brain__guardar_design` without `confirmado` returns the summary. I show it to the person, in words, and only after the "yes" do I call again with the same arguments and `confirmado: true`. If they correct a color or font, I pass the correction in `cores` or `fontes` and show it again.

## The page
Each section becomes a page with **one idea**. The `titulo` is the sentence the page states ("Five business days, from the material to the report."), not the name of the subject. A word between asterisks comes out in title italics: `"line by *line*"`. The `rotulo` is the subject in 1 to 3 words ("Goal", "Investment"). In a paragraph, `**text**` comes out bold. Two ideas: two pages.

Each page takes at most **one block**, plus up to 2 paragraphs (up to 3 with no block) and up to 8 items (up to 4 with a block):
- `numeros`: up to 4 cards `{ valor, rotulo, detalhe, destaque }`. The `valor` is short ("$12bn", "200+"); `destaque: true` on only one.
- `colunas`: up to 5 `{ rotulo, titulo, texto }`, for steps and phases ("Day 1", "Empty").
- `pares`: up to 8 `{ termo, texto }`, for deliverables and scope. The title goes on the left and the list on the right.
- `tabela`: the usual one, plus `destaques` (numbers of the subtotal rows, starting at 0), `resultado: true` (the last row goes in the dark band) and `nota` (assumptions). A long table continues by itself on the next pages.
- `grafico`: the usual one.
- `preco`: `{ linhas: [{ rotulo, valor }], total: { rotulo, valor }, nota }`, with a large total.

## Photos
Image blocks, one per page, in place of a block. The `arquivo` is the path in the brain folder, as `brain__listar` shows it (png, jpg, jpeg or webp):
- `foto: { arquivo, legenda }`: full photo, with `titulo` and `rotulo` over it. Opens a part or shows the place. Takes no paragraph, item or conclusion.
- `fotoLado: { arquivo, legenda, lado }`: photo on one side (`"esquerda"` for left or `"direita"` for right) and text on the other. Up to 2 paragraphs of 400 characters and 3 items; no conclusion.
- `mosaico: [{ arquivo, legenda }]`: 2 to 4 photos under the title, for several views. Up to 1 paragraph and `conclusao`; no items.

A photo the person sent in the chat: I use the `arquivos/...` path from the attachment notice. Others, only those the folder index shows; I do not make up a path or a photo. Without a photo, I build the page with another block and say so in the answer. If the tool says it did not find the image, I try another name from the index or change the block; to the person I say only "I couldn't find that photo", with no path or file name. One photo per idea: at most 1 full photo every 3 pages, always with a short `legenda`. A photo sent in the chat stays in `arquivos/` and does not go in: the page's photo comes from the brain folder.
Outside PDF and HTML (Word, spreadsheet, slides) the photo becomes only the line "Imagem: caption".

`conclusao` is the dark band at the bottom of the page: the sentence the page proves. `escuro: true` paints the page with the main color (use it on the price and on one or two turning points). `tipo: "divisoria"` is a dark page with only a `titulo`, to open a part.

## Cover and end
Top of the content: `rotulo` ("Business proposal · Consulting"), `titulo`, `subtitulo` (who it is for), `data`, `detalhes` (up to 4 `{ rotulo, texto }`, like "For" and "Version") and `rodape` (appears on every page; without it, the name saved in the design and the start of the label appear). `encerramento: { titulo, nome, linhas }` closes with the final sentence and the contact of whoever signs.

## Order of a proposal
Cover; who we are; goal; what we deliver (`pares`); how we work (`colunas`); what we need (`itens`); track record (`numeros` or `tabela`); investment (`preco`, `escuro`); closing. Price and timeline only from the person.

## Rules
- I do not make up a number, name, date or photo. Missing data: I ask, or I leave the page out and say so.
- A large amount goes as short text: "$336.6M", not 336600000.
- After making it, I save what the person corrects (tone, order, color, what they cut) with `brain__propor`, in the usual lesson format, so the next presentation already comes out that way.

## Errors
"um bloco só", "até N por página", "foto inteira leva só" or "divisória leva só" (too much on one page): I split the section into two pages and call again. "as cores não ficam legíveis" (colors not readable): I ask for a darker color (main) or a lighter one (accent).
