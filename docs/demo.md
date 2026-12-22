# Demonstração com dados fictícios

*[In English](en/demo.md)*

Uma instalação completa da Duarte Contabilidade, um escritório que não existe, com 84 clientes: a Marina (dona) e mais
cinco pessoas, sete agentes, oito projetos, cinco skills, nove rotinas, 35 conversas, memória, o consumo do dia e seis
propostas esperando o "sim". Serve para gravar vídeo e mostrar o produto sem abrir o dado de ninguém.

## Subir

O jeito curto é pelo Docker: [`docker.md`](docker.md), seção "Ver com dados fictícios". Sem ele:

No seu computador, não na VPS. Uma cópia do motor instala um workspace só: use uma cópia nova, com os pré-requisitos da
seção 2 do `INSTALAR.md`. Se este computador já tem outro brain instalado, a demo precisa de nomes próprios; o instalador
recusa e diz o que trocar.

```sh
npm ci
node ops/operacao/instalar.mjs --workspace "$HOME/revy-demo" --dono marina   # para no código que pede a senha
node ops/operacao/instalar.mjs senha                                         # a senha do painel, no seu terminal
node ops/operacao/demo.mjs --workspace "$HOME/revy-demo"                     # a história
node ops/operacao/instalar.mjs                                               # sobe os serviços e diz o endereço do painel
```

Entre no painel com o usuário `marina`. Para o chat responder, conecte um modelo em Configurações.

## O que é de verdade e o que não é

- As conversas, a memória e o gasto são inventados. O que você pedir no chat é respondido pelo modelo que você conectou,
  e gasta de verdade.
- O consumo do dia só aparece no dia em que a demo é criada: grave o vídeo nesse dia.
- As rotinas também rodam no horário, com esse modelo. Para não gastar, desligue-as na tela Rotinas.
- Nenhuma conta vem conectada. O cartão do "sim" de um e-mail só aparece com um Gmail ligado em Conexões: use uma conta
  criada para a demo e mande para um endereço seu, porque os `@exemplo.com.br` da história não são de ninguém.

## Mudar a história

O texto mora em `modelos/demo/` (`modelos/demo-en/`, o da instalação em inglês): `demo.json`, `skills/` e `arquivos/`. As datas são relativas (`diasAtras`, com a `hora`
da instalação nas conversas, `emDias` nos prazos), então a demo nunca parece velha no dia em que é criada.

## Começar de novo

O comando recusa rodar duas vezes no mesmo workspace. Para refazer, apague esta instalação e repita os passos:

```sh
node ops/operacao/instalar.mjs --desinstalar --apagar-dados   # apaga o workspace e o banco da demo
```
