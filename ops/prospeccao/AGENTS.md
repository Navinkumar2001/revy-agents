# ops/prospeccao

O agente de **Prospecção**: acha lojas, abre a conversa, acompanha cada lead até virar cliente ou se perder.
Ligado por `modulos.prospeccao` no cliente.json do workspace (`moduloLigado`); desligado, nada sobe.
Spec: "Agente de Prospecção" (2026-12-11-agente-prospeccao-design.md), nos specs do workspace do dono.

## Arquivos

- `regras.mjs`: regras puras sem estado. Relógio de SP (`FUSO`, `HORARIO_PADRAO`, `dataLocal`, `dentroDoHorario`, `horasUteis`),
  escada de preço (`proximoPreco`, a escada vem da configuração), texto (`normalizar`) e telefone (`paraE164`, `ehCelular`, `chaveTelefone`).
- `etapas.mjs`: a máquina de estados do lead, port exato do sistema antigo. A `etapa` interna (10 valores), as transições
  (`registrar`, `marcar`, `confirmarPix`, `confirmarCall`, `previa`, `conferir`, `assumir`, `devolver`), os relógios por lead
  (`devidoLembrete`, `motivoSemFollowUp`), o teto (`enviosQueContamHoje`, `tetoDoDia`) e a coluna do Quadro (`colunaDoLead`).
  Cada função recebe o lead e muda só ele; `registrar` devolve o envio `{ data, tipo }` para quem grava.
- `importar.mjs`: importa o formato antigo (`estado.json`, `wa-guarda.json`, `prints/`) com um arquivo de mapa do workspace. Só lê a origem,
  troca a chave PIX por `{{pix}}`, sai só com contagens (`--seco` nem abre o banco). Rodar de novo não duplica nem mexe em lead já importado.
- `conteudo.mjs`: o bloco `conteudo` do molde.json (textos, seções, cores, fontes, fotos) que um molde aplica sobre o HTML da base.
  Formato fechado, conferido contra o HTML (`conferirConteudo`) e aplicado por `montarHtmlSite`; nada de HTML ou CSS livre.
- `moldes-rascunho.mjs`: o molde que o agente propõe (`rascunho_molde`): rascunho na pasta do agente, vitrine inteira obrigatória,
  e `instalarMolde` + `commitarMolde` quando o dono aprova no cartão.
- `fotos.mjs` + `foto-processo.mjs`: busca no Unsplash/Pexels. Pexels: download com lista fixa de hosts (redirecionamento conferido a
  cada salto, tipo/tamanho/bytes), regravada como JPEG no Chromium travado. Unsplash (regras da API): nunca baixada; a ficha guarda o
  hotlink em images.unsplash.com (com o ixid), o fotógrafo e o perfil, o aviso de download vai uma vez na escolha, e o site do molde
  mostra "Fotos: <nome> no Unsplash" com os utm de `brain_prospeccao`. O print busca essas fotos só como imagem (print-processo.mjs).

- `eventos.mjs` + `trabalho.mjs`: o Trabalho do chat do agente. `registrarEvento` grava em `prospeccao_eventos` o que não tem hora
  em outra tabela (troca de etapa, por `mudarLead`; recusa e fila parada, pelo despacho). `trabalhoDoAgente` junta isso aos envios,
  ensaios, mensagens dos leads, buscas e avisos, um bloco por dia de SP, no máximo 300 eventos, com o nome limpo e sem telefone.

## Invariantes

- **Travas em código.** Etapa, teto, horário, lembrete único, follow-up único e escada são checados aqui, não no prompt.
  As transições e a ordem de recusa são as antigas; mudar alguma é decisão do dono (a spec, "O card do lead").
- **A coluna só segue a `etapa`.** Nada muda de coluna sozinho; `colunaDoLead` é a única tabela.
- **Dado de lead fora do git.** Nome de loja, telefone, texto de mensagem e chave PIX ficam no banco; fixture usa dado falso
  (`+55519999900NN`, "Loja Exemplo"). Nenhum log imprime telefone, nome de loja, texto nem a chave.
- **`enviadasPelaIA` guarda `{ hash, versao }`**: o hash do texto normalizado e a versão normalizada, nunca o texto cru.
- **Rodada do dono só com campos estruturados.** Texto de lead e de mensagem é dado de terceiro: não entra num pedido do dono
  fora dos campos permitidos, e na tela entra por `textContent`.
- Sem o nome do dono nem do primeiro cliente no código (`ops/comum/sem-gustavo.test.mjs`).
