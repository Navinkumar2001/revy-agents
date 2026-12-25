# Revy Agents no computador

App de desktop com dois modos, escolhidos na primeira abertura:

- **A, no meu servidor**: abre o painel que roda na VPS. As telas vêm do servidor: deploy do painel não pede app novo.
- **B, neste computador**: tudo roda dentro do app, sem Docker, Node, Git nem terminal. Ver "Modo B" abaixo. Windows e
  Mac (chip Apple e Intel; o que muda está em "No Mac"). Quem já usava o app do Mac num servidor continua nele.

Nos dois, o app cuida da janela, do ícone perto do relógio, do atalho `Ctrl+Alt+R` e de abrir quando o computador liga.

## Montar

```sh
cd desktop
npm install
npm test            # regras de endereço e navegação, e o modo B (banco e passos de verdade no Windows e no Mac)
npm run recursos    # recursos/: motor, git (MinGit no Windows), Postgres, npm e o OpenClaw que vão dentro do instalador (o modo B no `npm start` também usa)
npm start           # roda sem instalar
npm run windows     # recursos + dist/Revy-<versão>-instalador.exe
npm run mac         # recursos + dist/Revy-<versão>-<arquitetura>-mac.{dmg,zip} e latest-mac.yml, só da arquitetura do Mac que roda
```

O `npm install` no Mac recusa o `@embedded-postgres/windows-x64` (`os: win32`): antes, só na cópia local,
`npm pkg delete "devDependencies.@embedded-postgres/windows-x64"`.

## Assinatura

- Windows: sem assinatura. Na primeira vez o Windows mostra "O Windows protegeu o computador": "Mais informações", "Executar assim mesmo".
- Mac: assinatura ad-hoc (`identity: "-"`), sem conta de desenvolvedor da Apple. Montado no próprio Mac abre direto.
  Baixado, bloqueia na primeira vez: no macOS 14 ou anterior, clique direito no app em Aplicativos, "Abrir"; no macOS 15
  em diante, Ajustes do Sistema, Privacidade e Segurança, "Abrir Mesmo Assim". Último recurso:
  `xattr -dr com.apple.quarantine /Applications/Revy.app`. As atualizações seguintes não passam por isso (o app baixa sem
  a marca de quarentena).

## Como funciona

- Primeira abertura: pede o endereço do painel (`https://`, ou `http://` só para `localhost`). Fica em `config.json` na pasta de dados do app.
- Idioma: inglês, com a troca "English / Português" no canto das telas da primeira abertura (`paginas/idioma.js`). A escolha fica no
  `config.json` (`idioma`) e vale para as telas do app, o menu do ícone e o workspace que a primeira abertura cria; daí em diante o
  painel segue o idioma do workspace e o de cada pessoa. `REVY_IDIOMA=pt` ou `en` no ambiente vence. Quem já usava o app antes da
  escolha existir segue no idioma do computador, que era a regra até a 0.4.0 (`idiomaDoApp`, em `logica.mjs`).
- Navegação: o painel e o login do Cloudflare Access (que pode passar por Google, Microsoft ou GitHub) ficam na janela; link de fora
  abre no navegador.
- "Continuar com Google" do painel (`google.mjs`, nos dois modos): abre no navegador do computador, e não na janela. O Google proíbe
  login em janela embutida de aplicativo, e o cliente é um só para todas as instalações. O app abre uma porta em `127.0.0.1` só
  enquanto espera (10 min), guarda um segredo e manda ao painel o hash dele; o painel devolve o endereço que vai ao navegador e, na
  volta, um bilhete de 60 s que só vale junto do segredo. A janela troca os dois pela sessão e o app vem para a frente. Por isso
  `entrar.revyapp.com.br` **não** está em `LOGIN` (`logica.mjs`). App sem esta ponte num painel novo faz a ida dentro da janela, como antes.
- Fechar a janela esconde; sair é pelo menu do ícone perto do relógio. "Trocar o servidor…" volta à primeira tela.
- Avisos: o Electron não recebe Web Push. A cada 20 s o app pergunta ao painel (`/api/push/avisos`) o que saiu e mostra no Windows/Mac,
  menos quando a janela está na frente (a página já mostra). Clicar abre a tela do aviso.
- Testar sem mexer na Revy instalada: `REVY_DADOS=<pasta> npm start`.
- Atualização automática (`atualizacao.mjs`; no Mac, `atualizacao-mac.mjs`): ver "Atualizar" abaixo.

## Modo B (tudo neste computador)

- Primeira abertura em telas: nome, e-mail (assinam os commits do workspace) e pasta (padrão
  `Documentos\Revy`), sem senha: o app entra com um bilhete que vale uma vez, por 60 s, e "Abrir no navegador" também. O painel
  recebe só o hash dele, pela entrada padrão, que os agentes não alcançam (`local/modo-local.mjs`, `novoBilhete`;
  `site/servidor/bilhete.mjs`). A senha nasce no painel, quando a pessoa quer ou quando algo a pede.
- Na primeira vez que abre o painel, ele mostra a tela das três saídas (`/entrar/comecar`): Continuar com Google, Criar conta ou "Agora
  não" (`#agora-nao`). Respondida, não volta; as aberturas seguintes caem direto no painel. Quem automatiza a primeira abertura
  clica em "Agora não" (em inglês, "Not now").
- Depois o app abre a Configuração do painel (`/configuracoes`, o mesmo assistente da VPS) para conectar as contas **da própria pessoa**: chave do OpenCode Go ou da DeepSeek, o login do Claude dela (aqui o navegador
  alcança o CLI e o login termina sem código), a Composio dela e o GitHub. O GitHub CLI e o navegador dos testes, que só o
  app baixa, ficam na tela Preparar o Desenvolvedor, aberta por um botão do passo GitHub ou pelo ícone. Nenhuma chave vem
  embutida no app. O ícone tem "Configuração…" para voltar ao assistente.
- O workspace é um repositório git local, sem remoto. Os passos são os do instalador por terminal (`ops/operacao/instalar-workspace.mjs`).
- Dentro do app (`resources/`): o motor com o `node_modules` de produção, o MinGit (git e bash), os binários do Postgres, o npm
  e `openclaw/`: o OpenClaw da versão de `package.json → brain.openclaw` do motor já instalado, num arquivo só
  (`openclaw-<versão>.tgz`, sem os `.map`) e a ficha dele (`openclaw-<versão>.json`, com a versão e quantas entradas tem).
  Na pasta de dados do app (`%APPDATA%\Revy`): `openclaw/` (o runtime que roda), `claude-code/` (versão em
  `revy.claudeCode` deste package.json), `banco/` (Postgres e o log dele) e `logs/revy.log`.
- Primeira abertura (`local/tarefa.mjs baixar`): se `openclaw/` na pasta de dados não é a versão fixa inteira, o app extrai o
  tgz do instalador com o `tar.exe` do Windows (uns 8 s, contra 1 a 3 min do npm, que baixa ~330 pacotes e grava cada um;
  o instalador fica uns 135 MB maior).
  Extrai numa pasta ao lado e troca no fim, como o npm (`instalarDoPacote` em `ops/operacao/instalar-runtime.mjs`). O npm
  fica de reserva: tgz que falta, de outra versão ou estragado cai nele, e o `logs/revy.log` diz qual foi e por quê.
  Atualizar o app sem mudar `brain.openclaw` não mexe em `openclaw/`; com versão nova, o instalador novo já traz o tgz dela.
  O Claude Code continua baixado pelo npm na primeira abertura.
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
- Tela "preparando" (primeira instalação e toda abertura): barra de 0 a 100% que só anda para frente e só chega a 100% com o
  painel respondendo (`{ passo: "pronto" }` do `modo-local.mjs`). A conta fica em `paginas/progresso.js` (pesos por passo,
  teto, o que "já está aqui" não gasta barra), com teste em `progresso.test.mjs`. Os avisos trazem `fracao` e `teto` quando
  há medida: as entradas que o tar já extraiu (ou o log silly do npm, na reserva) para o OpenClaw
  (`local/openclaw-pronto.mjs`, `local/progresso-npm.mjs`) e o tamanho do binário do Claude Code no disco
  contra o `unpackedSize` do registro.
- Fora por enquanto: backup e assinatura paga (Apple e Microsoft).
- Testar sem mexer na Revy instalada nem no seu `~`: `REVY_DADOS=<pasta> REVY_CASA=<pasta> npm start`.

### No Mac

O mesmo modo B, com estas diferenças (o resto do código é um só; a plataforma entra como parâmetro, e os testes rodam no Windows):

- Pasta padrão: `~/Revy`, não Documentos. Documentos pede permissão do macOS, que volta a cada versão sem assinatura paga,
  e costuma ir para o iCloud. Dados em `~/Library/Application Support/Revy`.
- Node: `Contents/MacOS/node`, uma cópia do executável pequeno do app, feita no `depois-de-empacotar.cjs`, antes da
  assinatura. Nada escreve dentro do `Revy.app` depois de assinado.
- Postgres (`resources/postgres`): do zip oficial da EDB, só os programas usados e as bibliotecas que eles pedem
  (`macho.mjs`), cortados para a arquitetura com `lipo`. Escuta só em `127.0.0.1`: sem socket Unix, que tem limite de 104
  letras no caminho. Sobe com `LC_ALL=C`.
- git (`resources/git`): o dugite-native, sem o gerenciador de senhas e o LFS. O `/usr/bin/git` de um Mac limpo é um
  atalho que abre a instalação das ferramentas da Apple, então o app nunca conta com ele. O `bin/git` é um roteiro que acha
  a pasta sozinho. O bash é o do sistema (3.2).
- Assinatura: `assinar-mac.mjs` assina ad-hoc cada binário que não tem assinatura válida (no chip Apple, sem ela o processo
  morre), e o `signIgnore` do `package.json` impede o electron-builder de refazer.
- Quarentena: ao preparar, o app tira a marca `com.apple.quarantine` dele mesmo, depois que a pessoa já o liberou. Aberto do
  dmg ou da cópia temporária do macOS, oferece mover para Aplicativos.
- Processos: achados por `ps` e `lsof` (o OpenClaw troca o próprio título); encerrados com SIGTERM e, 5 s depois, SIGKILL.
- Teste de verdade: workflow `mac-local-teste` (à mão). Monta o dmg num Mac do GitHub e roda `mac-de-ponta-a-ponta.mjs`:
  cria a conta pela tela, grava agente e conversa, fecha, troca o app, derruba, reabre. O minuto de macOS custa dez vezes o de Linux.

## Atualizar

- De onde: GitHub Releases do repositório público `gacherubini/revy-releases` (só instaladores, nenhum código), em
  `build.publish` do `package.json`, o único lugar. O app não leva token (repositório público).
- O app instalado confere 30 s depois de abrir e a cada 4 h e baixa em segundo plano. Pronto, aparece a pílula
  "Atualização pronta · Reiniciar" no pé da barra lateral (e "Reiniciar para atualizar" no menu do ícone). Reiniciar
  desliga serviços e banco antes de o instalador rodar; quem não clica atualiza ao sair.
- Mac: o electron-updater no Mac (Squirrel.Mac) só aceita app assinado com Developer ID, então o Mac tem o atualizador
  dele (`atualizacao-mac.mjs`), com o mesmo ritmo e a mesma pílula. Ele lê o `latest-mac.yml` do release mais recente,
  baixa o `.zip` da arquitetura do Mac (arm64 ou x64), confere o sha512 do yml antes de abrir, abre com `ditto` em
  `atualizacao/` na pasta de dados e confere o `Revy.app` (bundle id `com.revy.desktop`, versão maior, `codesign --verify`).
  No "Reiniciar", o app atual vira `Revy.app.old`, o novo entra no lugar e o `.old` sai; se falhar no meio, o `.old`
  volta. Só segue endereços de `github.com/gacherubini/revy-releases`. Rodando do dmg, da quarentena do macOS ou sem
  permissão na pasta do app, não baixa: a pílula vira "Nova versão · Baixar" e abre a página do release.
- Publicar uma versão (Windows e Mac juntos): subir `version` no `package.json`, fazer merge e empurrar a tag
  `desktop-v<versão>` (à mão, o workflow `desktop-release` só monta; publica com a opção `publicar`). O `.github/workflows/desktop-release.yml` monta o
  NSIS no Windows e os dmg/zip em dois Macs (um de cada arquitetura; o `juntar-yml-mac.mjs` faz um `latest-mac.yml` só), cria o release `v<versão>` em `revy-releases` como rascunho com tudo (o `.exe`,
  o `latest.yml`, os dmg, os zip, o `latest-mac.yml` e os `.blockmap`) e só então publica. Usa o segredo
  `RELEASES_TOKEN` (fine-grained PAT com Contents read/write só no `revy-releases`).

  ```sh
  git tag desktop-v<versão> && git push origin desktop-v<versão>
  ```

  À mão, só o Windows, de um PC: `export GH_TOKEN=$(gh auth token); npm run recursos && npx electron-builder --win --publish always`.
  Não faça isso numa versão que vai ter Mac: o release sairia sem o `latest-mac.yml`.
- Testar sem publicar: servir `latest.yml` e o instalador numa pasta local (`npx http-server dist -p 8089`) e abrir o
  `dist/win-unpacked/Revy.exe` com `REVY_ATUALIZACAO_URL=http://127.0.0.1:8089/`. Não clicar em reiniciar no PC que já
  tem a Revy instalada: o instalador grava por cima dela.

## Lançar uma versão, passo a passo

1. Tudo o que vai na versão já está na `main` (PRs mergeados).
2. Num PR só para isso, subir `version` em `desktop/package.json` (`npm version <versão> --no-git-tag-version` dentro de
   `desktop/`) e fazer merge.
3. Empurrar a tag da versão a partir da `main`:

   ```sh
   git fetch origin && git tag desktop-v<versão> origin/main && git push origin desktop-v<versão>
   ```

4. Acompanhar em Actions › `desktop-release` (de 15 a 30 min). O GitHub cancela o job do Mac com chip Apple quando falta máquina: refazer só
   ele, com `gh run rerun <rodada> --failed`. Os jobs (`versao`, `windows`, `mac` arm64 e x64, `publicar`) têm de
   ficar verdes. Se algum falha, o release fica em rascunho em `revy-releases` e nenhum app recebe nada: corrigir, apagar
   o rascunho e a tag (`git push origin :desktop-v<versão>`) e repetir.
5. Conferir o release `v<versão>` em `revy-releases`: `Revy-<v>-instalador.exe`, `Revy-<v>-{arm64,x64}-mac.{dmg,zip}`,
   `latest.yml`, `latest-mac.yml`, os `.blockmap` e os dois `codigo-fonte-de-terceiros` (Windows e Mac).
6. Os apps instalados recebem sozinhos (até 4 h, ou "Procurar atualização" no menu do ícone).

Antes da tag, provar que quem já tem o app recebe a versão nova sem perder nada: rodar `desktop-release` à mão (só monta) e,
com o número dessa rodada, `gh workflow run windows-atualizacao-teste.yml -f rodada=<id>`. Ele instala a versão publicada num
Windows limpo, cria conta, agente e conversa, atualiza pelo próprio app e confere (`windows-atualizacao.mjs`). Sem `rodada` e com
`--ref <ramo>`, monta ali mesmo o instalador do ramo. Com `-f interromper=true`, também corta a primeira subida do gateway em vários
instantes e confere que a seguinte sobe em menos de um minuto (`windows-gateway-interrompido.mjs`).

A tag tem de bater com a `version` do `package.json`: o job `versao` recusa se não bater ou se a versão já foi publicada.

## O token `RELEASES_TOKEN`

O workflow roda no repositório do motor e publica no `revy-releases` (público). O token padrão do Actions só mexe no
próprio repositório, por isso o segredo. É um fine-grained PAT do dono, só com o `revy-releases` e só "Contents: Read
and write" (Metadata read-only vem junto).

- Criar: github.com › Settings › Developer settings › Fine-grained tokens › Generate new token
  (`https://github.com/settings/personal-access-tokens/new`).
- Guardar: repositório do motor › Settings › Secrets and variables › Actions › `RELEASES_TOKEN`.
- Venceu (o job `versao` ou `publicar` falha com 401/403): gerar outro igual e trocar o valor do segredo. Nada no código
  muda.

## Problemas que já aconteceram

- **O gateway fica 5 minutos sem subir, calado, depois de uma queda no meio da primeira subida.** O OpenClaw 2026.9.6 não anota quem
  tomou algumas travas e espera o prazo delas; o `gateway.sh` as solta antes de subir (`ops/agente/trava-dos-plugins.mjs`).
- **O gateway não sobe nunca mais, com "attempt to write a readonly database".** A queda foi enquanto o OpenClaw criava o banco de
  estado, que ficou com uma gravação pela metade. O mesmo `trava-dos-plugins.mjs` faz o SQLite desfazê-la. Prova só disso:
  `gh workflow run windows-atualizacao-teste.yml --ref <ramo> -f so_o_banco=true`.
- **Painel local não sobe no app instalado** ("o painel não respondeu em 90 s"). O motor empacotado não tem `.git`;
  qualquer código que rode `git` na pasta do motor ao subir o painel quebra só no app instalado, nunca nas builds de teste
  que rodam de dentro do repositório. Teste o motor de `resources/motor` de um app instalado, não só o `npm start`.
- **Serviços do modo local continuam vivos depois de trocar de modo.** "Tentar de novo" criava outro supervisor sem
  desligar o anterior. Hoje `ligar()` é um por vez e desliga o que sobrou; na subida em modo servidor o app encerra
  sobras do modo local (só processos do próprio app).
- **O menu Iniciar abre uma build velha.** `dist/win-unpacked/Revy.exe` de uma build de teste pode virar o atalho "Revy"
  do Windows, e o app só deixa uma instância aberta: abrir a instalada só traz a velha para a frente. Gere builds de teste
  numa pasta própria (`-c.directories.output=dist-teste`) e apague depois.
- **Release sem Mac.** Publicar do PC (`electron-builder --win --publish always`) deixa o release sem `latest-mac.yml`, e
  os Macs param de ver atualizações. Versão nova sai sempre pelo workflow.
