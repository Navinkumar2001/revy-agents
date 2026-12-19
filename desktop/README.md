# Revy no computador

App de desktop com dois modos, escolhidos na primeira abertura:

- **A, no meu servidor**: abre o painel que roda na VPS. As telas vêm do servidor: deploy do painel não pede app novo.
- **B, neste computador**: tudo roda dentro do app, sem Docker, Node, Git nem terminal. Ver "Modo B" abaixo.

Nos dois, o app cuida da janela, do ícone perto do relógio, do atalho `Ctrl+Alt+R` e de abrir quando o computador liga.

## Montar

```sh
cd desktop
npm install
npm test            # regras de endereço e navegação, e o modo B (banco e passos de verdade no Windows)
npm run recursos    # recursos/: motor, MinGit, Postgres e npm que vão dentro do instalador (o modo B no `npm start` também usa)
npm start           # roda sem instalar
npm run windows     # recursos + dist/Revy-<versão>-instalador.exe
npm run mac         # dist/*.dmg e *.zip (rodar num Mac)
```

## Assinatura

- Windows: sem assinatura. Na primeira vez o Windows mostra "O Windows protegeu o computador": "Mais informações", "Executar assim mesmo".
- Mac: assinatura ad-hoc (`identity: "-"`), só para teste. Montado no próprio Mac abre direto. Baixado, bloqueia na primeira vez:
  Ajustes do Sistema, Privacidade e Segurança, "Abrir Mesmo Assim", ou `xattr -dr com.apple.quarantine /Applications/Revy.app`.

## Como funciona

- Primeira abertura: pede o endereço do painel (`https://`, ou `http://` só para `localhost`). Fica em `config.json` na pasta de dados do app.
- Navegação: o painel e o login (Cloudflare Access, Google, Microsoft, GitHub) ficam na janela; link de fora abre no navegador.
- Fechar a janela esconde; sair é pelo menu do ícone perto do relógio. "Trocar o servidor…" volta à primeira tela.
- Avisos: o Electron não recebe Web Push. A cada 20 s o app pergunta ao painel (`/api/push/avisos`) o que saiu e mostra no Windows/Mac,
  menos quando a janela está na frente (a página já mostra). Clicar abre a tela do aviso.
- Testar sem mexer na Revy instalada: `REVY_DADOS=<pasta> npm start`.
- Sem atualização automática por enquanto: o repositório é privado. Versão nova do app = instalar o `.exe` novo por cima.

## Modo B (tudo neste computador)

- Primeira abertura em telas: nome, e-mail (assinam os commits do workspace), senha do painel e pasta (padrão
  `Documentos\Revy`). Depois, conectar as contas **da própria pessoa**: chave do OpenCode Go ou da DeepSeek, ou o login do
  Claude dela; e a Composio dela (endereço do MCP e chave). Nenhuma chave vem embutida no app.
- O workspace é um repositório git local, sem remoto. Os passos são os do instalador por terminal (`ops/operacao/instalar-workspace.mjs`).
- Dentro do app (`resources/`): o motor com o `node_modules` de produção, o MinGit (git e bash), os binários do Postgres e o npm.
  Na pasta de dados do app (`%APPDATA%\Revy`): `openclaw/` (OpenClaw na versão de `package.json → brain.openclaw` do motor),
  `claude-code/` (versão em `revy.claudeCode` deste package.json), `banco/` (Postgres e o log dele) e `logs/revy.log`.
  Os dois primeiros são baixados na primeira abertura.
- Node: o próprio app (`ELECTRON_RUN_AS_NODE`). Um link físico `node.exe` ao lado do `Revy.exe` deixa os scripts que chamam
  `node` pelo PATH (gateway.sh, hooks) acharem ele. `bin/` na pasta de dados tem `npm`/`npx` (e `.cmd`) que rodam o npm de
  dentro do app: o gateway do OpenClaw instala plugins com `npm.cmd` na primeira subida.
- `npm run windows` monta `recursos/` e o `depois-de-empacotar.cjs` copia para `resources/` (não é `extraResources`: o
  electron-builder tira as pastas `node_modules` dali).
- Banco: `pg_ctl start` com log em arquivo, nunca o postgres como filho com pipe (no Windows o postmaster morria com o app e
  o `pg_ctl stop` seguinte falhava). Sair desliga os serviços e depois o banco (`stop -m fast`, com `immediate` e por fim
  `taskkill` só se não sair). Se o app cair, o banco fica de pé e a próxima abertura desliga e sobe de novo.
- Serviços: painel e gateway sempre de pé (voltam se caem); timer a cada minuto, timer lento a cada 15 e vigia a cada 5,
  uma rodada por vez. Cada um roda pela mesma linha da tarefa agendada (`servico.mjs rodar <nome> --raiz <workspace>`), e
  com `BRAIN_SUPERVISOR=desktop` o `servico.mjs reiniciar` só mata: quem sobe de novo é o app. Portas conferidas a cada abertura.
- Fora por enquanto: WhatsApp pessoal, atualização automática, backup, Mac e assinatura.
- Testar sem mexer na Revy instalada nem no seu `~`: `REVY_DADOS=<pasta> REVY_CASA=<pasta> npm start`.
