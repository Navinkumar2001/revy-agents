---
name: gerar-arquivo
description: Makes a PDF, Word document, spreadsheet, CSV, slides or HTML page when the person asks "make a PDF of this", "send it to me as a spreadsheet". Use for content that has to leave the chat. Do not use for a short answer, for editing a file in the brain folder or for a secret.
tools: brain
owner: dono
---

# gerar-arquivo

## When to use
The person asks for the content as a file: "make a PDF of this", "put together a spreadsheet", "slides for the meeting". A short answer that fits in the chat needs no file.

## When not to use
- Short answer that fits in the chat: I do not make a file.
- Editing a file already in the brain folder: I use `brain__propor_edicao`, which saves right away for the owner and goes to them to approve when it is someone else's.
- Secret, password, token or key: never goes in a file.

## Steps
1. I gather the content with the usual tools (brain folder, what the person gave me). A secret never goes in the file.
2. Something new (report, proposal, slides): `brain__listar` on `Resources/documentos` and I open with `brain__ler_documento` whatever looks like the request, to follow the house standard. The look comes from the person's design (what they saved), otherwise the installation's (`Resources/design/tokens.json`), otherwise a neutral default; the tool applies colors, fonts, spacing and logo by itself. I do not choose colors or fonts separately.
3. I choose the format:
   - `pdf`: to read and send. Cover, table of contents, header, footer and page number.
   - `docx`: to edit later. Cover, Word table of contents (updates on opening), header, footer and tables with repeated headers.
   - `xlsx`: numbers. One sheet per section, highlighted header, filter, frozen panes, number format, native chart and print setup.
   - `csv`: table only, to import.
   - `pptx`: to present. Cover, agenda with 3 or more sections, one subject per slide, speaker notes and native chart.
   - `html`: self-contained page to see in the browser, with the same design.
   Unsure between reading and editing, `pdf`; between spreadsheet and CSV, `xlsx`.
4. I structure the content:
   - Top: `titulo` and `subtitulo`; optional `data`, `autor`, `rodape`, `capa` and `sumario`.
   - `secoes`: each with `titulo`, `paragrafos`, `itens`, `tabela`, `grafico` and, when it makes sense, `notas` and `quebraPagina`.
   - `tabela`: `colunas`, `linhas`, `legenda`, `formatos`, `validacoes` and `total`.
   - `grafico`: `tipo` (`barras` for bars or `linha` for a line), `titulo`, `legenda`, `rotulos` and `valores`.
5. I call `brain__gerar_arquivo` with `formato`, `conteudo` and an optional `nome`.
6. I end the answer with one line containing only `MEDIA:<path>`, exactly the path the tool returned.

## Recipes
- **Report:** `pdf` with `capa: true`, `data`, `autor` and `sumario: true`. One section per subject, `quebraPagina: true` on the main ones, tables with `legenda` and, if there is a comparison, a bar chart.
- **Proposal:** `pdf` (or `docx` if it will be edited) with cover and table of contents. Fixed sections: scope, assumptions, what is not included, timeline, price and validity.
- **Spreadsheet:** `xlsx` with one section per sheet. `colunas` are the headers. Use `formatos`: `numero`, `moeda`, `porcentagem` (0.15 = 15%), `data` (YYYY-MM-DD) or `texto`. Use `validacoes` for status columns: `{ "coluna": "Status", "valores": ["Open", "Done"] }`. To add up, use `total: true`; the Total row goes at the bottom with `=SUM(...)`, not in the middle.
- **Presentation to show:** `pdf` (or `html`) with `modelo: "apresentacao"`: 16:9 pages, cards, columns, table, chart, price and photos. Before putting it together, I read `Skills/gerar-arquivo/apresentacao.md` (look at the person's examples and design, one idea per page, outline before making it). New design, from an old PPTX or PDF: `brain__design_do_exemplo` and `brain__guardar_design`.
- **Presentation to edit:** `pptx` with one idea per section; up to 2 paragraphs or 5 items; `notas` with what the presenter says. Slide tables up to 5 columns and 14 rows; the rest continues on the next slides. Use a bar chart to compare and a line chart for change over time.

## Quality rules
- Short section title; the first sentence says what the section delivers.
- Numbers go as numbers, not text. Dates as `YYYY-MM-DD`; percentages as fractions (0.15 = 15%).
- Without `formatos`, the tool guesses: a header with `%`/share and values between 0 and 1 becomes a percentage; price or revenue becomes currency; the rest, a number. When unsure, declare `formatos`.
- Document tables up to 6 columns; on slides, up to 5. Columns that are too wide break the layout.
- `quebraPagina: true` starts the section on a new page in `pdf`, `docx` and `html`. In `pptx` each section is already a slide.
- `capa` and `sumario` are automatic when there is `data`/`autor` and 3 or more titled sections; I can force them with `true` or `false`.
- `total: true` adds up the table's numeric columns; percentages are left out. In `xlsx`, the Total row uses `=SUM(...)` and recalculates when the data changes. Use it only when the columns can be added up (hours, quantities, amounts).
- `notas` is what the presenter says; it only appears in `pptx`, up to 2,000 characters.
- Word and PowerPoint use the names of the brand's fonts; if a font is not installed where the file is opened, the program replaces it. The PDF has the fonts embedded.
- `xlsx` and `pptx` draw native charts; in `xlsx` the chart reads the sheet's cells and follows edits. In `docx`, the chart becomes a table with the same data.
- Images in the body of the document are not accepted; the design system's logo goes on the cover and, in DOCX/PPTX, also in the header. In PDF/HTML, the running header has title, date and page number.

## Output format
One sentence on what is in the file, and the `MEDIA:` line last.

## Known errors
- Validation error (table with too many columns, text too long, chart other than bars/line) → I fix the content and call again.
- `csv` requires a table. Without one, I offer `xlsx`.
- PDF depends on Chrome or Edge on the machine; if missing, the tool says so. It is not a content error.
- File in the brain folder: I save it with `brain__propor`; for the owner it saves right away, for someone else it goes to the owner to approve.

## Example requests
- "Make a PDF with this week's summary."
- "Send me this list as a spreadsheet."
- "Create a presentation with the project summary."
- "Put together a PDF proposal with scope, timeline and next steps."
- "Make a project report with a table and a chart."

## Test cases
`casos.json`: PDF of the summary with `MEDIA:`, and a list that becomes a spreadsheet.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
