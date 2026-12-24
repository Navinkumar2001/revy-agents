# Instalar o brain neste computador

[English](docs/en/install.md)

Este arquivo é para um agente de código (Claude Code, Codex ou parecido) seguir no computador de outra pessoa.
Siga as seções na ordem. Cada passo diz o que rodar, o que a saída quer dizer e onde parar para a pessoa agir.

Nos comandos, `<motor>` é a pasta do clone (`revy-agents`) e `<workspace>` é a pasta dos dados (`~/brain`, se ninguém
escolheu outra). Rode tudo de dentro de `<motor>`.

## Antes de começar: regras

- Nunca digite, leia, peça na conversa nem imprima uma senha, uma chave ou um token.
- Nunca edite o `.env` do workspace e nunca mostre o conteúdo dele. Quem escreve nele são o instalador e o `modelos.mjs chave`.
- Nunca rode `sudo` você mesmo: ele pede a senha do sistema. Todo comando com `sudo` vai para o terminal da pessoa.
- Como administrador, só o instalador de um pré-requisito (seção 2) que a pessoa aprovou.
- Nunca mexa em `~/.openclaw` (o OpenClaw padrão), em outra pasta `~/.openclaw-*` nem num `openclaw` instalado no sistema.
- Não edite arquivos do motor. Um arquivo mudado ali trava o `--atualizar`.
- `--atualizar`, `--desinstalar` e `--apagar-dados` só quando a pessoa pedir.
- Mensagem que você não entende: mostre à pessoa como veio e pare. As mensagens do instalador já saem sem segredo.

### Passos que só a pessoa faz

Estes pedem senha, chave, login ou confirmação digitada, sem eco:
- `gh auth login` (seção 3);
- `node ops/operacao/instalar.mjs senha` (seção 5);
- `node ops/agente/modelos.mjs chave ...` (seção 6);
- `node ops/operacao/instalar.mjs --desinstalar --apagar-dados` (seção 9);
- todo comando com `sudo` (seção 2).

Para esses, peça à pessoa para abrir um terminal dela (PowerShell ou Windows Terminal no Windows; Terminal no macOS e no
Linux), entrar na pasta do motor (`cd <motor>`), rodar o comando e digitar ali. Ela avisa quando terminar.

Não serve o `!` do Claude Code, um pipe nem `echo ... |`. O comando vê que não há terminal, sai com código 2 e não grava
nada. E o que fosse digitado ficaria na conversa.

### O prazo dos seus comandos

Na primeira vez o instalador baixa o OpenClaw pelo npm, baixa a imagem do Postgres (`docker pull`, sem barra de progresso)
e espera o gateway ficar pronto (de 1 a 2 minutos, no máximo 4). O total passa fácil de 10 minutos. O Claude Code corta
um comando em 2 minutos por padrão.

- Rode em segundo plano e leia a saída quando terminar (no Claude Code, `run_in_background`), ou dê o prazo máximo da sua
  ferramenta.
- Não mate o processo no meio. Se ele for cortado mesmo assim, rode o mesmo comando de novo: ele continua de onde parou.
- Vale também para `npm ci` e `--atualizar`.

### Outro brain no mesmo computador

Veja só os nomes das variáveis `BRAIN_*` do shell, nunca os valores (pode haver senha neles):

```powershell
Get-ChildItem Env:BRAIN_* | Select-Object -ExpandProperty Name
```

```bash
env | cut -d= -f1 | grep '^BRAIN_'
```

O instalador as ignora; `servico.mjs`, `diagnostico.mjs` e `modelos.mjs`, não. Por isso:
- passe sempre `--raiz "<workspace>"` ao `servico.mjs` e ao `diagnostico.mjs`;
- se apareceu `BRAIN_WORKSPACE` ou `BRAIN_RAIZ`, a pessoa tira as duas no terminal dela antes do `modelos.mjs chave`:
  `Remove-Item Env:BRAIN_WORKSPACE, Env:BRAIN_RAIZ -ErrorAction SilentlyContinue` no PowerShell,
  `unset BRAIN_WORKSPACE BRAIN_RAIZ` no bash. Vale só para aquele terminal.

## 1. O que é e o que se instala

O brain é um agente de IA que conhece o dono, lê os sistemas dele e pede um "sim" antes de agir fora.

| O quê | Onde |
|---|---|
| O motor (o código) | `<motor>`, a pasta do clone |
| O workspace (dados da pessoa, repositório git, `.env`) | `~/brain`, ou a pasta do `--workspace` |
| Um OpenClaw só deste motor, na versão fixa | `<motor>/runtime` (nada global) |
| O perfil `revy` do OpenClaw (sessões do gateway) | `~/.openclaw-revy` |
| O banco Postgres, no Docker | container `revy-banco-banco-1`, volume `revy-banco_dados`, porta 5434 ou a próxima livre |
| Serviços `revy-gateway`, `revy-painel`, `revy-timer`, `revy-timer-lento`, `revy-vigia` | Agendador de Tarefas no Windows, launchd no macOS, systemd do usuário no Linux |
| Serviço `revy-whatsapp-pessoal`, registrado mas parado | Só sobe quando a pessoa conecta o próprio WhatsApp em Conexões (docs/whatsapp-pessoal.md) |
| O painel | `http://127.0.0.1:<porta>` (8787 ou a próxima livre), só nesta máquina |
| Os apps que o Desenvolvedor faz, quando você toca em **Abrir o app** | a porta do painel + 1, só nesta máquina; se estiver ocupada, `PAINEL_APPS_PORT` no `.env` do workspace |

O gateway usa a porta 18800 ou a próxima livre. No Windows os serviços rodam com a pessoa logada.

O Telegram vem depois, em outra etapa: o token do bot e a conta do dono se ligam pelo painel (Configurar da Revy), e o WhatsApp também. Esta instalação não liga Telegram nem WhatsApp.

## 2. Pré-requisitos

Node 24 (24.16 ou maior, abaixo da 25), npm, Git, Git Bash (Windows), Docker rodando, `gh` (GitHub CLI) e, no Linux, o
linger do usuário. O instalador confere todos menos o `gh`. Se falta algo, ele para com o código `10` e imprime uma linha
`falta <item>: <como instalar>` para cada um.

Antes de instalar qualquer coisa, mostre à pessoa o comando e espere o "pode". Depois de instalar, abra um terminal novo:
o PATH só muda nele. Se o comando continuar sumido para você, peça à pessoa para reiniciar o agente.

**Windows** (PowerShell; o winget pode abrir uma janela de permissão para a pessoa aceitar):

```powershell
winget install --id Git.Git -e
winget install --id GitHub.cli -e
winget install --id Docker.DockerDesktop -e
```

- O Git for Windows traz o Git Bash. O Docker Desktop pode pedir para reiniciar; depois, abra-o uma vez e aceite os termos.
- Node 24: o instalador `.msi` em https://nodejs.org/dist/latest-v24.x/. Tem de ser a 24, não a mais nova.

**macOS** (Homebrew):

```bash
brew install git gh
brew install --cask docker-desktop
```

- Node 24 pelo nvm (https://github.com/nvm-sh/nvm, o comando de instalação está no README dele) e `nvm install 24`.
  Abra o Docker Desktop uma vez e aceite os termos.

**Linux** (Debian e Ubuntu). O que usa `sudo` é no terminal dela:

- Git: `sudo apt install git`, no terminal dela.
- `gh`: pelo repositório oficial do cli.github.com, com os comandos da seção "Debian" de
  https://github.com/cli/cli/blob/trunk/docs/install_linux.md, no terminal dela. Não use o `gh` do apt da distribuição:
  as versões 2.45 e 2.46 que vêm nela não funcionam mais com o GitHub.
- Docker Engine pelo guia oficial, https://docs.docker.com/engine/install/, no terminal dela.
- Node 24 pelo nvm, como no macOS (sem `sudo`; esse você pode rodar).

Depois do Docker, estes três, no terminal da pessoa:

```bash
sudo usermod -aG docker $USER        # docker sem sudo; vale depois de sair e entrar de novo na sessão
sudo systemctl enable --now docker   # o Docker abre no boot
loginctl enable-linger $USER         # os serviços rodam sem sessão aberta; pode pedir a senha
```

**Docker abrindo no login.** No Windows e no macOS: Docker Desktop, Settings, General, ligue "Start Docker Desktop when
you sign in to your computer". No Linux, o `systemctl enable` acima resolve. Sem isso, o banco não volta depois de
reiniciar.

**Node pelo nvm.** Os serviços guardam o caminho do Node que rodou o instalador. Não desinstale essa versão depois.

Para conferir: `node --version`, `git --version`, `gh --version` e `docker info --format "{{.ServerVersion}}"` (um
número; erro quer dizer Docker fechado).

## 3. Clonar

O login é no terminal da pessoa. Ele abre o navegador, e você não vê o token:

```bash
gh auth login
gh auth setup-git
```

O `gh auth setup-git` deixa o git usar esse login. Sem ele, o `--atualizar` não consegue buscar a versão nova.

Clone numa pasta fora do OneDrive, do Dropbox e do iCloud (a sincronização segura arquivos e atrapalha a troca do
OpenClaw). A pasta pessoal serve.

```bash
gh repo clone gacherubini/revy-agents
cd revy-agents
git checkout --detach estavel
npm ci
```

- Deu certo: o `git checkout` termina com `HEAD is now at ...` e o `npm ci` com `added ... packages`.
- `--detach does not take a path argument 'estavel'` ou `pathspec 'estavel' did not match`: falta a tag da versão estável. Rode
  `git fetch origin tag estavel` e repita. Se continuar (`couldn't find remote ref`), o repositório ainda não tem versão
  estável: pare e avise a pessoa. Não siga pela `main`: o `--atualizar` só anda até essa tag.
- Depois do checkout não existe `ops/operacao/instalar.mjs`: a versão estável é de antes do instalador. Pare: a pessoa
  pede a quem a convidou uma versão estável nova.

## 4. Instalar

```bash
node ops/operacao/instalar.mjs
```

- `--workspace <pasta>`: onde ficam os dados. Padrão: a da última vez neste motor, senão `~/brain`.
- `--dono <nome>`: o usuário do painel. Padrão: o da última vez, senão o nome do git.
- Idioma: o workspace novo nasce em inglês. Para nascer em português, ponha `pt` na variável `REVY_IDIOMA` antes da primeira vez (`$env:REVY_IDIOMA="pt"` no PowerShell, `export REVY_IDIOMA=pt` no bash). Cada pessoa também escolhe o dela em Meu perfil.
- A pasta tem de estar vazia, não existir ainda, ou já ser o workspace desta instalação. Com outras coisas dentro (um repositório git, notas), o instalador sai com `2` e "Não mexi em nada"; o mesmo vale para o motor, a pasta pessoal ou uma pasta que contém um deles. Escolha outra pasta com `--workspace`; não ponha o brain dentro de uma pasta que já é de outra coisa.
- No PowerShell o `~` não vale para o node: `--workspace "$HOME\meu-brain"`. No bash: `--workspace ~/meu-brain`.

Rode em segundo plano. Rodar de novo é seguro: continua de onde parou e não apaga nem regenera nada. Na primeira vez ele
para no código `11`, na senha: é o esperado.

| Código | Quer dizer | O que você faz |
|---|---|---|
| `0` | Instalado. A última linha é `pronto: painel em http://127.0.0.1:<porta> (usuário <dono>)`. | Seções 6 e 7. |
| `1` | Erro. A mensagem diz o que houve e, quase sempre, o que fazer. | Veja abaixo da tabela. |
| `2` | Opção errada (`uso: ...`), pasta do `--workspace` recusada (`... Não mexi em nada. Escolha uma pasta vazia ...`) ou sem terminal (`sem terminal: ...`, no `senha` e no `--desinstalar --apagar-dados`). Leia a mensagem: ela diz qual. | Confira o comando, escolha outra pasta, ou peça à pessoa que rode no terminal dela. |
| `10` | Falta pré-requisito: uma linha `falta <item>: <como>` para cada um. | Seção 2. Instale com o "pode" da pessoa e rode de novo. |
| `11` | Falta a senha do painel. | **Pare.** Seção 5. |
| `12` | O OpenClaw recusou a config do gateway. Saem até 20 linhas do erro, já sem segredo. | `falta o OpenClaw da instalação em ...`: rode o instalador de novo. Outra coisa: rode mais uma vez; se repetir, pare e passe as linhas à pessoa, para ela mandar a quem a convidou. Não edite o motor para contornar. |
| `13` | Os serviços foram registrados, mas algo não respondeu em 4 minutos: `não ficou de pé: <gateway, painel, banco>; veja <log>`. | Veja abaixo da tabela. **Não abra o log**: ele não passa pela máscara. |
| `14` | O git não tem nome e e-mail, que vão nos commits do workspace. | Pergunte à pessoa o nome e o e-mail. Com o "pode" dela, rode `git config --global user.name "<nome>"` e `git config --global user.email <email>`. Rode o instalador de novo com as opções que a mensagem repete. |

**Linhas `aviso:` são normais.** Elas saem em toda rodada, o instalador segue e você também: conte à pessoa em uma frase e
continue, não pare por elas.
- `aviso: confira que o Docker abre no login; senão o banco não volta depois de reiniciar o computador`: a pessoa abre o
  Docker Desktop, em Settings, e liga "Start Docker Desktop when you sign in". Sai sempre, mesmo com ela ligada.
- `aviso: sem o Claude Code (claude), o Claude no Chat do painel não aparece`: o resto funciona sem ele.
- `modelo: nenhum conectado ainda` e a frase `Conecte um modelo: ...`: é a seção 6, depois da senha.

**Código `13`.** Espere um minuto (no Windows o agendador tenta de novo a cada minuto) e rode o instalador de novo. Se
`banco` está na lista, confira o Docker. Para ver o que falta, estes dois, que não imprimem valores:

```bash
node ops/operacao/servico.mjs estado --raiz "<workspace>"
node ops/operacao/diagnostico.mjs --raiz "<workspace>"
```

O `diagnostico.mjs` numa instalação local lê o `.env` do workspace e mostra só nomes, nunca valores, e não cobra nada
da VPS (Telegram, backup, alerta, DeepSeek, Groq). Sem modelo conectado sai `aviso: modelo: Conecte um modelo...`: é
normal até a seção 6, e não impede o `pronto`. `pendente` ou `erro` em `OPENCLAW_GATEWAY_TOKEN`, `BRAIN_DB_URL`,
`openclaw-runtime` ou `banco` é real: rode o instalador de novo. Não peça à pessoa chave de Telegram, DeepSeek ou Groq.

Se não bastar, pare. Peça à pessoa para abrir o log que a mensagem aponta no terminal ou no editor dela, e para não colar
o conteúdo na conversa: ela conta o que viu, ou manda a quem a convidou.

**Código `1`.** Leia a mensagem. Três casos pedem decisão da pessoa:
- `... é de outra instalação deste computador ...`, `... já existe e não é desta instalação ...` ou outra recusa por nome
  em uso: os nomes padrão já são de outro brain ou de outro OpenClaw. Veja "Usar nomes próprios". Não apague nem renomeie
  a outra pasta.
- `já existe um banco revy-banco, de uma instalação anterior, e este workspace não tem a senha dele`: pare. A pessoa
  decide: ou ela mesma põe a senha antiga no `.env`, ou apaga os dados antigos com os comandos `docker` da mensagem.
  Apagar não tem volta.
- `o OpenClaw deste motor está ... rode node ops/operacao/instalar.mjs --atualizar`: os serviços rodam com outra versão.
  Conte à pessoa e, com o "pode", siga a seção 8.

Docker fechado, rede ou antivírus segurando a pasta `runtime`: a mensagem diz; resolva e rode de novo. Qualquer outra
mensagem: mostre à pessoa e pare.

### Usar nomes próprios

Os nomes padrão (`revy`, `revy-`, `revy-banco`) são fixos no modelo do workspace. Duas instalações no mesmo computador com
eles dividiriam a pasta do perfil, os serviços e o banco. Se o instalador recusa por isso, ou se a pessoa já tem outro brain
ou um OpenClaw seu em `~/.openclaw-revy`:

1. Antes de instalar nele, crie `<workspace>/config/cliente.json` com este conteúdo inteiro.
2. Troque `ana` e `Ana` por um nome da pessoa: letras minúsculas, números e hífen, começando por letra.
3. Rode `node ops/operacao/instalar.mjs --workspace "<workspace>"`.

```json
{
  "nome": "Ana",
  "idioma": "pt",
  "fuso": null,
  "local": true,
  "perfil": "ana",
  "prefixoUnits": "ana-",
  "rotuloMac": "dev.ana.",
  "projetoBanco": "ana-banco",
  "pastaDados": ".local/share/ana",
  "canalMotor": "estavel",
  "terminal": false,
  "ocultar": ["tela", "whatsapp", "telegram"],
  "esteira": { "donosMain": [], "orgsBarradas": [], "qaBarrado": [] },
  "modulos": { "pessoas": true, "memoriaProjetos": true, "entrevista": true, "promocaoMemoria": true, "contasClaude": true, "desenvolvedor": true, "rotinas": true, "telegramAgentes": true }
}
```

- Uma pasta só com esse arquivo conta como vazia.
- O perfil fica em `~/.openclaw-ana`, os serviços são `ana-gateway` e os outros, e o banco é `ana-banco`.
- Depois de instalado, um nome só muda depois de um `--desinstalar`. O `projetoBanco` nem assim.
- Um segundo brain no mesmo computador precisa de outro clone do motor: um motor instala um workspace só.

## 5. Pare: a senha do painel

Com o código `11`, pare. A pessoa roda, no terminal dela:

```bash
node ops/operacao/instalar.mjs senha
```

- Pede `Senha nova de <dono> (mínimo 10 caracteres):` e `De novo:`. Nada aparece na tela.
- Deu certo: `senha de <dono> gravada; agora rode o instalar de novo`.
- `as duas não batem; nada mudou`, `a senha precisa de pelo menos 10 caracteres` ou `cancelado` (código 130): ela roda
  de novo.
- `sem terminal: ...` (código 2): rodou pelo `!` ou por pipe. Nada foi gravado.

Quando ela avisar, rode o instalador de novo (`node ops/operacao/instalar.mjs`). Agora ele registra os serviços, espera o
gateway e termina com `pronto: painel em ...` e uma linha "Conecte um modelo".

## 6. Conectar um modelo

Sem modelo, o painel abre, mas o agente não responde. A pessoa roda um destes, no terminal dela (há também
`chave deepseek`, para a chave direta do DeepSeek):

```bash
node ops/agente/modelos.mjs chave opencode-go    # DeepSeek pelo OpenCode Go (assinatura no opencode.ai)
node ops/agente/modelos.mjs chave anthropic      # Claude pela chave da API da Anthropic (console.anthropic.com)
```

- Pede a chave, que não aparece na tela.
- Deu certo: `chave gravada no .env (<VARIAVEL>); modelo padrão: <modelo>; gateway e painel reiniciados`. O gateway leva até uns 30 segundos para responder depois dessa linha: não reinicie de novo; confira com os comandos do código `13` (seção 4).
- `a chave tem caracteres que não esperava; confira e cole de novo`: ela copia de novo, sem espaço nem aspas.
- `a chave está salva, mas não reiniciou: <nomes>. Rode: ...`: você roda
  `node ops/operacao/servico.mjs reiniciar <nomes> --raiz "<workspace>"`.
- `sem terminal: ...` (código 2) ou `cancelado` (código 130): como na seção 5.

## 7. Abrir o painel

A linha `pronto: painel em http://127.0.0.1:<porta> (usuário <dono>)` tem o endereço. A pessoa abre no navegador e entra
com esse usuário e a senha dela. Você não entra por ela. Para conferir depois: os dois comandos do código `13`.

## 8. Atualizar

Só quando a pessoa pedir.

```bash
node ops/operacao/instalar.mjs --atualizar
```

Busca a tag `estavel`, roda `git checkout --detach estavel` no motor (nunca `git pull`), `npm ci`, o OpenClaw da versão
fixa, a migração do banco, e reinicia o gateway e o painel. No Windows para os cinco serviços durante a troca (o agente
fica fora do ar uns minutos) e os religa no fim, dando certo ou não. Sai com 0 ou 1. Depois de "reiniciados" o gateway leva até uns 30 segundos para responder: não reinicie de novo; confira com os comandos do código `13` (seção 4).

| Mensagem | O que fazer |
|---|---|
| `não atualizei: offline` | Sem internet, ou o git sem o login: a pessoa roda `gh auth setup-git` no terminal dela. Rode de novo. |
| `não atualizei: sem-remoto` ou `não atualizei: pausado` | Pare e conte à pessoa. |
| `não atualizei: espera-o-git-sync` | Um arquivo do motor foi editado. Rode `git status` e mostre à pessoa. Não descarte a mudança sem ela. |
| `... a atualização parou: <motivo>. ...` | Resolva o motivo e rode `--atualizar` de novo. |
| `... Rode: node ops/operacao/servico.mjs ...` | Rode o comando da mensagem com `--raiz "<workspace>"`. |
| `esta instalação foi desinstalada ...` ou `serviços: nenhum registrado, ...` | Rode o instalador (seção 4). |

**Se o terminal fechou no meio** (janela fechada, processo morto, computador desligado): rode
`node ops/operacao/instalar.mjs --atualizar` de novo. Ele sabe que parou no meio, termina a troca e religa os serviços,
mesmo sem internet. Até lá os serviços podem estar parados. Não apague à mão `runtime`, `runtime.novo`, `runtime.velho`
nem `estado/` dentro do motor.

## 9. Desinstalar

Só quando a pessoa pedir.

```bash
node ops/operacao/instalar.mjs --desinstalar
```

Tira os cinco serviços, apaga `~/.openclaw-revy` e para o banco. Isso apaga as sessões do gateway e, quando o ChatGPT
entrar, o login dele. Ficam o workspace, o volume do banco e `<motor>/estado/instalacao.json`: as conversas do painel estão
no Postgres e não se perdem. Para voltar a usar, rode o instalador.

Para apagar os dados também, a pessoa roda, no terminal dela:

```bash
node ops/operacao/instalar.mjs --desinstalar --apagar-dados
```

Ele lista o que vai sumir e só apaga se ela digitar `apagar`. Sem terminal sai com `2`; com Ctrl-C, `130`; nos dois nada foi apagado. Some o workspace, o volume do banco (todas as conversas do
painel), o `instalacao.json` e o perfil. A pasta do motor e os backups de `~/Revy-backups` ficam.

O que ele apaga:
- Só o que prova ser desta instalação. O que é de outra, recusa sem mexer em nada. O que não dá para provar, deixa no
  lugar e diz onde está: mostre à pessoa e não apague você.
- O workspace só se a pasta estava vazia antes da instalação. Nunca o motor, a pasta pessoal, `~/.openclaw` nem outro perfil.
- Parou no meio: a mensagem diz o que já saiu e o que resolver. Resolva e rode o mesmo comando: ele continua de onde parou.

## 10. Backup

Um por dia, sozinho, na primeira vez depois das 2h30 em que o computador está ligado: banco, conversas, workspace e chaves, num
arquivo cifrado em `~/Revy-backups`. Ficam os 7 últimos. As mensagens do WhatsApp pessoal não vão. Para guardar em outro
lugar (pendrive, pasta de nuvem), ponha `BACKUP_DESTINO=<pasta que já existe>` no `.env` do workspace.

Conte à pessoa duas coisas: os backups estão no mesmo disco, então ela precisa copiar os `.gbb` para fora de vez em quando; e eles
só abrem com a `BACKUP_CHAVE` do `.env`, que ela guarda em outro lugar. Você não lê nem mostra essa chave.

Um agora, sem esperar (troca o de hoje, se já existe): `node ops/operacao/servico.mjs rodar backup --raiz "<workspace>"`.
O resultado fica em `<workspace>/.git/brain-servico-backup.log`.

Para abrir um backup numa pasta vazia, a pessoa põe a chave na variável `BACKUP_CHAVE` do terminal dela e roda
`node ops/operacao/backup.mjs restaurar <arquivo.gbb> <pasta vazia>`. Saem ali o workspace, o perfil do OpenClaw e
`brain-banco.dump`. Não copie por cima de uma instalação de pé: o começo de `ops/operacao/backup.mjs` diz a ordem.

## 11. Avisos

Conte à pessoa antes de terminar:

- **`terminal: true`** no `<workspace>/config/cliente.json` (workspace novo nasce com `false`) dá ao dono, pelo agente, um shell nesta máquina
  sem pedir o "sim": o agente roda comandos e lê qualquer arquivo que o usuário lê. Para ligar, ponha
  `"terminal": true` nesse arquivo (o Claude Code do chat também depende dele) e rode `node ops/operacao/servico.mjs reiniciar gateway painel --raiz "<workspace>"`.
- **Gemini** (quando entrar): no plano grátis do AI Studio, o Google pode usar os dados para treinar os modelos dele.

## 12. Sem terminal: o app Revy Agents

Quem só quer abrir o painel de um servidor (ou, no Windows, rodar tudo no computador) não precisa deste arquivo: o app fica
em https://github.com/gacherubini/revy-releases/releases/latest. O app não é assinado pela Apple nem pela Microsoft, então
a primeira abertura pede um passo da pessoa:

- **Windows** (`Revy-<versão>-instalador.exe`): "O Windows protegeu o computador", "Mais informações", "Executar assim mesmo".
- **Mac** (`Revy-<versão>-arm64-mac.dmg` para chip Apple, `-x64-mac.dmg` para Intel): abrir o dmg e arrastar o app Revy para
  Aplicativos. No macOS 14 ou anterior, **clique direito** no app Revy em Aplicativos, **Abrir**, e **Abrir** de novo. No macOS 15
  em diante: abrir uma vez (ele recusa), Ajustes do Sistema, Privacidade e Segurança, **Abrir Mesmo Assim**. No Mac o app
  só abre o painel de um servidor; o modo "neste computador" é só do Windows por enquanto.

Depois disso as atualizações chegam sozinhas nos dois (pílula "Atualização pronta · Reiniciar" no pé da barra). No Mac, se
o app estiver rodando de dentro do dmg ou numa pasta sem permissão, a pílula diz "Nova versão · Baixar" e abre a página.
