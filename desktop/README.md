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
- Atualização automática (`atualizacao.mjs`, electron-updater): ver "Atualizar" abaixo.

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
- Acesso completo: escolhido na primeira abertura (padrão desligado) e trocado depois no menu do ícone, com o aviso "o agente
  pode ler, mudar e rodar qualquer coisa neste computador". Grava `terminal` no `config/cliente.json` do workspace; o
  `claudeSemTerminal: true` deixa o Claude Code no Chat nos dois casos. Desligado: Claude sem Bash, arquivos só na worktree
  da conversa, web e conexões; o Desenvolvedor aparece mas explica que precisa do Acesso completo. Ligado: shell do dono como
  na VPS e o Desenvolvedor roda.
- Preparar o Desenvolvedor (menu do ícone, e sozinho ao ligar o Acesso completo): entra no GitHub da pessoa pelo código de
  aparelho (o app baixa o `gh` oficial com sha256 conferido para `gh/` e guarda o login em `gh-config/`, e liga o git a ele
  com `gh auth setup-git`), baixa o Chromium do QA para `navegadores/` (Playwright do motor) e mostra o Node, npm e git que
  o app já traz. Outra linguagem (Python, Go…) é instalação da pessoa; a tela diz isso.
- WhatsApp pessoal: o `servico.mjs subir` no app deixa um arquivo em `estado/servicos-pedidos/`; o app confere a cada 2 s e
  sobe o serviço, que só volta se cair com erro. Só roda com o app aberto (o computador desligado desconecta).
- Fora por enquanto: backup, Mac e assinatura.
- Testar sem mexer na Revy instalada nem no seu `~`: `REVY_DADOS=<pasta> REVY_CASA=<pasta> npm start`.

## Atualizar

- De onde: GitHub Releases do repositório público `gacherubini/revy-releases` (só instaladores, nenhum código), em
  `build.publish` do `package.json`, o único lugar. O app não leva token (repositório público).
- O app instalado confere 30 s depois de abrir e a cada 4 h, baixa em segundo plano e pergunta "Reiniciar para atualizar"
  (também no menu do ícone). Reiniciar desliga serviços e banco antes de o instalador rodar; quem escolhe "Depois" atualiza
  ao sair.
- Publicar uma versão: subir `version` no `package.json`, montar e mandar o `.exe`, o `.blockmap` e o `latest.yml` para uma
  release nova (o electron-builder usa o `GH_TOKEN` de quem publica, com escrita no `revy-releases`):

  ```sh
  cd desktop
  export GH_TOKEN=$(gh auth token)
  npm run recursos && npx electron-builder --win --publish always
  ```

  Ou, com o `dist/` já montado: `gh release create v<versão> --repo gacherubini/revy-releases dist/Revy-<versão>-instalador.exe dist/Revy-<versão>-instalador.exe.blockmap dist/latest.yml --title "Revy <versão>"`.
- Testar sem publicar: servir `latest.yml` e o instalador numa pasta local (`npx http-server dist -p 8089`) e abrir o
  `dist/win-unpacked/Revy.exe` com `REVY_ATUALIZACAO_URL=http://127.0.0.1:8089/`. Não clicar em reiniciar no PC que já
  tem a Revy instalada: o instalador grava por cima dela.
