# Instalar o brain neste computador

Este arquivo é para um agente de código (Claude Code, Codex ou parecido) seguir no computador de outra pessoa.
Siga as seções na ordem. Cada passo diz o que rodar, o que a saída quer dizer e onde parar para a pessoa agir.

Nos comandos, `<motor>` é a pasta do clone (`brain-motor`) e `<workspace>` é a pasta dos dados (`~/brain`, se ninguém
escolheu outra). Rode tudo de dentro de `<motor>`.

## Antes de começar: regras

- Nunca digite, leia, peça na conversa nem imprima uma senha ou uma chave. Quem digita é a pessoa, no terminal dela.
- Nunca edite o `.env` do workspace. Quem escreve nele são o instalador e o `modelos.mjs chave`.
- Nunca rode nada com `sudo` ou como administrador, a não ser o instalador de um pré-requisito (seção 2) que a pessoa
  aprovou.
- Nunca mexa em `~/.openclaw` (o OpenClaw padrão), em outra pasta `~/.openclaw-*` nem num `openclaw` instalado no sistema.
- Não edite arquivos do motor. Um arquivo mudado ali trava o `--atualizar`.
- `--atualizar`, `--desinstalar` e `--apagar-dados` só quando a pessoa pedir.
- Uma mensagem que você não entende: mostre à pessoa como veio e pare. As mensagens já saem sem segredo.

### Passos que só a pessoa faz

Três comandos pedem algo digitado sem eco: `instalar.mjs senha`, `modelos.mjs chave` e `--desinstalar --apagar-dados`.
Para esses, peça à pessoa:

1. abrir um terminal dela (PowerShell ou Windows Terminal no Windows; Terminal no macOS e no Linux);
2. entrar na pasta do motor (`cd <motor>`);
3. rodar o comando e digitar ali.

Não serve o `!` do Claude Code, um pipe nem `echo ... |`. O comando vê que não há terminal, sai com código 2 e não grava
nada. E o que fosse digitado ficaria na conversa.

### O prazo dos seus comandos

O instalador demora. Na primeira vez:
- baixa o OpenClaw pelo npm (alguns minutos);
- baixa a imagem do Postgres (`docker pull`, alguns minutos, sem barra de progresso);
- espera o gateway ficar pronto (de 1 a 2 minutos, no máximo 4).

O total passa fácil de 10 minutos. O Claude Code corta um comando em 2 minutos por padrão.
- Rode em segundo plano e leia a saída quando terminar (no Claude Code, `run_in_background`). Ou dê o prazo máximo da sua
  ferramenta.
- Não mate o processo no meio. Se ele for cortado mesmo assim, rode o mesmo comando de novo: ele continua de onde parou e
  não apaga nada.
- Vale também para `npm ci` e `--atualizar`.

### Outro brain no mesmo computador

Veja se o shell tem variáveis de outro brain:

```powershell
Get-ChildItem Env:BRAIN_*
```

```bash
env | grep '^BRAIN_'
```

O instalador ignora essas variáveis. O `servico.mjs`, o `diagnostico.mjs` e o `modelos.mjs` não ignoram. Por isso:
- passe sempre `--raiz "<workspace>"` ao `servico.mjs` e ao `diagnostico.mjs`;
- se apareceu `BRAIN_WORKSPACE` ou `BRAIN_RAIZ`, peça à pessoa para tirá-las no terminal dela antes do `modelos.mjs chave`
  (`Remove-Item Env:BRAIN_WORKSPACE, Env:BRAIN_RAIZ -ErrorAction SilentlyContinue` no PowerShell,
  `unset BRAIN_WORKSPACE BRAIN_RAIZ` no bash). Isso vale só para aquele terminal.

## 1. O que é e o que se instala

O brain é um agente de IA que conhece o dono, lê os sistemas dele e pede um "sim" antes de agir fora. Esta instalação põe
no computador:

| O quê | Onde |
|---|---|
| O motor (o código) | a pasta do clone, `<motor>` |
| O workspace (dados da pessoa, um repositório git, o `.env`) | `~/brain`, ou a pasta do `--workspace` |
| Um OpenClaw só deste motor, na versão fixa | `<motor>/runtime` (nada global) |
| O perfil `revy` do OpenClaw (sessões do gateway) | `~/.openclaw-revy` |
| O banco Postgres, no Docker | container `revy-banco-banco-1`, volume `revy-banco_dados`, porta 5434 ou a próxima livre |
| Cinco serviços: `revy-gateway`, `revy-painel`, `revy-timer`, `revy-timer-lento`, `revy-vigia` | Agendador de Tarefas no Windows, launchd no macOS (`dev.revy.*`), systemd do usuário no Linux |
| O painel | `http://127.0.0.1:<porta>` (8787 ou a próxima livre), só nesta máquina |

O gateway usa a porta 18800 ou a próxima livre. As portas ficam no `.env` do workspace.

No Windows os serviços rodam com a pessoa logada, sem senha guardada. Depois de reiniciar o computador, eles voltam quando
ela entra.

O Telegram vem depois, em outra etapa. Esta instalação não liga Telegram nem WhatsApp.

## 2. Pré-requisitos

O instalador confere tudo e, se falta algo, para com o código `10` e uma linha por item: `falta <item>: <como>`.

| Item | O que o instalador diz quando falta |
|---|---|
| `node` | `falta node: Node 24 (>= 24.16): instale pelo nodejs.org ou pelo nvm (o motor tem .nvmrc)` |
| `npm` | `falta npm: o npm que vem com o Node: reinstale o Node pelo nodejs.org` |
| `git` | `falta git: Git: git-scm.com` |
| `git-bash` (só Windows) | `falta git-bash: Git Bash: vem no Git for Windows (git-scm.com)` |
| `docker` | `falta docker: Docker rodando: Docker Desktop no Windows e no macOS, Docker Engine no Linux` |
| `linger` (só Linux) | `falta linger: rode loginctl enable-linger $USER (pode pedir sua senha)` |

Dois avisos não param a instalação:
- `aviso: sem o Claude Code (claude), o Claude no Chat do painel não aparece`
- `aviso: confira que o Docker abre no login; senão o banco não volta depois de reiniciar o computador`

Para clonar, a pessoa precisa também do `gh` (GitHub CLI). O instalador não confere esse.

Antes de instalar qualquer coisa, mostre à pessoa o comando e espere o "pode". Alguns instaladores abrem janela própria ou
pedem permissão de administrador. Depois de instalar, abra um terminal novo: o PATH só muda nele. Se o comando continuar
sumido para você, o seu processo precisa ser reaberto: peça à pessoa para reiniciar o agente.

**Windows** (PowerShell):

```powershell
winget install --id Git.Git -e
winget install --id GitHub.cli -e
winget install --id Docker.DockerDesktop -e
```

- O Git for Windows traz o Git Bash.
- Node 24: o instalador `.msi` em https://nodejs.org/dist/latest-v24.x/. Tem de ser a 24, não a mais nova.
- O Docker Desktop pode pedir para reiniciar o computador. Depois, abra-o uma vez e aceite os termos.

**macOS** (com Homebrew):

```bash
brew install git gh
brew install --cask docker
```

- Node 24 pelo nvm (https://github.com/nvm-sh/nvm, o comando de instalação está no README dele), e depois `nvm install 24`.
- Abra o Docker Desktop uma vez e aceite os termos.

**Linux** (Debian e Ubuntu):

```bash
sudo apt install git gh
```

- Docker Engine pelo guia oficial: https://docs.docker.com/engine/install/
- Depois do Docker:

  ```bash
  sudo usermod -aG docker $USER        # docker sem sudo; vale depois de sair e entrar de novo na sessão
  sudo systemctl enable --now docker   # o Docker abre no boot
  loginctl enable-linger $USER         # os serviços rodam sem sessão aberta; pode pedir a senha: terminal da pessoa
  ```

- Node 24 pelo nvm, como no macOS.

**Docker abrindo no login.** No Windows e no macOS: Docker Desktop, Settings, General, ligue "Start Docker Desktop when you
sign in to your computer". No Linux, o `systemctl enable` acima resolve. Sem isso, o banco não volta depois de reiniciar.

**Node pelo nvm.** Os serviços guardam o caminho do Node que rodou o instalador. Não desinstale essa versão depois.

Para conferir:

```bash
node --version                               # v24.16 ou maior, abaixo da 25
git --version
docker info --format "{{.ServerVersion}}"    # um número; erro quer dizer Docker fechado
gh --version
```

## 3. Clonar

O motor é privado. A pessoa precisa de uma conta no GitHub com convite para o repositório `gacherubini/revy`: quem
passou este arquivo para ela faz o convite.

O login é no terminal da pessoa. Ele abre o navegador, e você não vê o token:

```bash
gh auth login
gh auth setup-git
```

O `gh auth setup-git` deixa o git usar esse login. Sem ele, o `--atualizar` não consegue buscar a versão nova.

Escolha uma pasta fora do OneDrive, do Dropbox e do iCloud: a sincronização segura arquivos e atrapalha a troca do OpenClaw.
A pasta pessoal serve.

```bash
gh repo clone gacherubini/revy
cd brain-motor
git checkout --detach estavel
npm ci
```

- Deu certo: o `git checkout` termina com `HEAD is now at ...` e o `npm ci` com `added ... packages`.
- `pathspec 'estavel' did not match`: a tag não veio. Rode `git fetch origin tag estavel` e repita. Se continuar, pare e
  diga à pessoa para falar com quem a convidou.
- Depois do checkout não existe `ops/operacao/instalar.mjs`: a versão estável ainda é de antes do instalador. Pare e diga
  à pessoa para pedir a quem a convidou uma versão estável nova.

## 4. Instalar

```bash
node ops/operacao/instalar.mjs
```

Opções:
- `--workspace <pasta>`: onde ficam os dados. Padrão: a da última vez neste motor, senão `~/brain`.
- `--dono <nome>`: o usuário do painel. Padrão: o da última vez, senão o nome do git.

No PowerShell o `~` não vale para o node; escreva o caminho inteiro:

```powershell
node ops/operacao/instalar.mjs --workspace "$HOME\meu-brain"
```

```bash
node ops/operacao/instalar.mjs --workspace ~/meu-brain
```

Rode em segundo plano (veja "O prazo dos seus comandos"). Rodar de novo é seguro: continua de onde parou e não apaga nem
regenera nada.

A primeira rodada termina assim, com o código `11`:

```
requisitos: ok
aviso: ...
OpenClaw 2026.9.6: instalado em <motor>/runtime
workspace: <workspace>
dono: <dono>
.env: gerei OPENCLAW_GATEWAY_TOKEN, BRAIN_DB_SENHA, BRAIN_DB_URL, BRAIN_DB_PORTA, BRAIN_GATEWAY_PORTA, PAINEL_PORT
portas: gateway 18800, painel 8787, banco 5434
banco: subindo (na primeira vez baixa a imagem e leva alguns minutos)...
banco: de pé e migrado
modelo: nenhum conectado ainda
config do gateway: válida
falta a senha: rode `node ops/operacao/instalar.mjs senha` no seu terminal e depois rode o instalar de novo
```

### Códigos de saída

| Código | Quer dizer | O que você faz |
|---|---|---|
| `0` | Instalado. A última linha é `pronto: painel em http://127.0.0.1:<porta> (usuário <dono>)`. | Seção 6, depois a 7. |
| `1` | Erro. A mensagem diz o que houve e, quase sempre, o que fazer. | Veja "Quando a saída é 1", abaixo. |
| `2` | Opção errada na linha de comando. Sai a linha `uso: ...`. | Confira o comando. Valor vazio em `--workspace` ou `--dono` também cai aqui. |
| `10` | Falta pré-requisito. Uma linha `falta <item>: <como>` para cada um. | Seção 2. Instale com o "pode" da pessoa e rode o instalador de novo. |
| `11` | Falta a senha do painel. | **Pare.** Seção 5. |
| `12` | O OpenClaw recusou a config do gateway. Sai `config do gateway: recusada; as últimas linhas:` e até 20 linhas, já sem segredo. | Leia as linhas. `falta o OpenClaw da instalação em ...`: rode o instalador de novo, ele refaz o runtime. `configuração de modelo inválida em config/modelo.json`: alguém mexeu nesse arquivo; mostre à pessoa. Outra coisa: rode o instalador mais uma vez; se repetir, pare e passe as linhas à pessoa, para ela mandar a quem a convidou. Não edite o motor para contornar. |
| `13` | Os serviços foram registrados, mas algo não respondeu em 4 minutos. Sai `não ficou de pé: <gateway, painel, banco>; veja <workspace>/.git/brain-servico-gateway.log`. | Espere um minuto (no Windows o agendador tenta de novo a cada minuto) e rode o instalador de novo. Se `banco` está na lista, confira o Docker. Para ver mais: `node ops/operacao/servico.mjs estado --raiz "<workspace>"` e `node ops/operacao/diagnostico.mjs --raiz "<workspace>"`, que não imprimem valores. O log não passa por máscara: se abrir, leia só o fim e não copie para a conversa linha com chave ou token. |
| `14` | O git não tem nome e e-mail, que vão nos commits do workspace. | Pergunte à pessoa o nome e o e-mail que ela quer nos commits. Com o "pode" dela, rode `git config --global user.name "<nome>"` e `git config --global user.email <email>`. Depois rode o instalador de novo, com as opções que a mensagem repete no fim. |

### Quando a saída é 1

As mais comuns:

- `... é de outra instalação deste computador ...`, `... já existe e não é desta instalação ...`,
  `... sem openclaw.json mas com outros arquivos ...` ou `o serviço revy-gateway já existe e não é de um brain`:
  os nomes padrão já estão em uso. Veja "Usar nomes próprios", abaixo. Não apague nem renomeie a outra pasta.
- `este motor já instala <pasta>`: este clone já serve outro workspace. Pare e pergunte à pessoa. O `--apagar-dados` que a
  mensagem cita apaga aquele workspace e o banco dele: só ela decide.
- `já existe um banco revy-banco, de uma instalação anterior, e este workspace não tem a senha dele`: pare. A pessoa
  decide: ou ela mesma põe a senha antiga no `.env`, ou apaga os dados antigos com os comandos `docker` da mensagem.
  Apagar não tem volta.
- `o OpenClaw deste motor está ... rode node ops/operacao/instalar.mjs --atualizar`: os serviços rodam com um OpenClaw de
  outra versão. Conte à pessoa e, com o "pode", siga a seção 8.
- `os nomes em <workspace>/config/cliente.json não são os desta instalação: ...`: alguém mudou um nome nesse arquivo. A
  mensagem diz qual campo voltar e para qual valor. Com o "pode" da pessoa, faça só essa troca e rode de novo.
- `... não tem "local": true, e este instalador só faz instalação local`: o `<workspace>/config/cliente.json` não é o de uma
  instalação local. Use o modelo de "Usar nomes próprios".
- `o docker não subiu o banco: ...`, `o banco não respondeu em 60 s: ...` ou
  `não deu para ver se já existe um banco ...`: o Docker está fechado ou ainda subindo. Abra o Docker Desktop (ou
  `docker info` no Linux), espere ele responder e rode de novo.
- `npm não instalou o OpenClaw ...`: rede ou registro do npm. Rode de novo.
- `o sistema não deixou trocar a pasta <motor>/runtime (EPERM) ...`: o antivírus está examinando os arquivos novos, ou
  há uma janela aberta na pasta. O OpenClaw de antes continua funcionando. Feche o que estiver na pasta, espere um minuto
  e rode de novo.
- `... num disco que não responde ...`: o workspace ou o motor estão num disco externo desligado. A pessoa liga o disco.

### Usar nomes próprios

Os nomes padrão (`revy`, `revy-`, `revy-banco`) são fixos no modelo do workspace. Duas instalações no mesmo computador com
eles dividiriam a pasta do perfil, os serviços e o banco. Quando o instalador recusa por isso, ou quando a pessoa já tem
outro brain ou um OpenClaw seu em `~/.openclaw-revy`, dê nomes próprios ao workspace:

1. Antes de instalar nele, crie `<workspace>/config/cliente.json` com este conteúdo inteiro.
2. Troque `ana` e `Ana` por um nome da pessoa: letras minúsculas, números e hífen, começando por letra.
3. Rode `node ops/operacao/instalar.mjs --workspace "<workspace>"`.

```json
{
  "nome": "Ana",
  "local": true,
  "perfil": "ana",
  "prefixoUnits": "ana-",
  "rotuloMac": "dev.ana.",
  "projetoBanco": "ana-banco",
  "pastaDados": ".local/share/ana",
  "canalMotor": "estavel",
  "terminal": true,
  "ocultar": ["tela", "whatsapp", "telegram"],
  "esteira": { "donosMain": [], "orgsBarradas": [], "qaBarrado": [] },
  "modulos": { "pessoas": true, "memoriaProjetos": true, "entrevista": true, "promocaoMemoria": true, "contasClaude": true }
}
```

- Uma pasta só com esse arquivo conta como vazia.
- Com esses nomes, o perfil fica em `~/.openclaw-ana`, os serviços são `ana-gateway` e os outros, e o banco é `ana-banco`.
- Depois de instalado, um nome só muda depois de um `--desinstalar`. O `projetoBanco` nem assim: o volume com os dados
  guarda o nome de antes.
- Um segundo brain no mesmo computador precisa de outro clone do motor: um motor instala um workspace só.

## 5. Pare: a senha do painel

Com o código `11`, pare e peça à pessoa para rodar **no terminal dela** (veja "Passos que só a pessoa faz"):

```bash
node ops/operacao/instalar.mjs senha
```

- Ele pede `Senha nova de <dono> (mínimo 10 caracteres):` e `De novo:`. Nada aparece na tela enquanto ela digita.
- Deu certo: `senha de <dono> gravada; agora rode o instalar de novo`.
- `as duas não batem; nada mudou` ou `a senha precisa de pelo menos 10 caracteres`: ela roda de novo.
- `cancelado` (código 130): ela apertou Ctrl-C. Roda de novo.
- `sem terminal: ...` (código 2): rodou pelo `!` ou por pipe. Nada foi gravado: tem de ser num terminal dela.

Ela avisa que terminou. Então você roda o instalador de novo:

```bash
node ops/operacao/instalar.mjs
```

Desta vez ele registra os serviços e espera o gateway. O fim fica assim:

```
config do gateway: válida
serviços: revy-gateway, revy-painel, revy-timer, revy-timer-lento, revy-vigia
esperando o gateway ficar pronto (leva de 1 a 2 minutos)...
pronto: painel em http://127.0.0.1:8787 (usuário <dono>)
Conecte um modelo: no seu terminal, rode node ops/agente/modelos.mjs chave opencode-go (DeepSeek) ou node ops/agente/modelos.mjs chave anthropic (Claude).
```

## 6. Conectar um modelo

Sem modelo, o painel abre, mas o agente não responde. A chave também é digitada pela pessoa, **no terminal dela**:

```bash
node ops/agente/modelos.mjs chave opencode-go    # DeepSeek pelo OpenCode Go (assinatura no opencode.ai)
node ops/agente/modelos.mjs chave anthropic      # Claude pela chave da API da Anthropic (console.anthropic.com)
```

Basta um dos dois. Existe também `chave deepseek`, para a chave direta do DeepSeek.

- Ele pede a chave, que não aparece na tela.
- Deu certo: `chave gravada no .env (<VARIAVEL>); modelo padrão: <modelo>; gateway e painel reiniciados`.
- `a chave tem caracteres que não esperava; confira e cole de novo`: ela copia de novo, sem espaço nem aspas, e roda de
  novo.
- `a chave está salva, mas não reiniciou: <nomes>. Rode: node ops/operacao/servico.mjs reiniciar <nomes>`: a chave
  ficou. Você roda `node ops/operacao/servico.mjs reiniciar <nomes> --raiz "<workspace>"`.
- `sem terminal: ...` (código 2) ou `cancelado` (código 130): como na seção 5.

## 7. Abrir o painel

A linha `pronto: painel em http://127.0.0.1:<porta> (usuário <dono>)` tem o endereço. A pessoa abre no navegador e entra
com esse usuário e a senha que ela criou. Você não entra por ela. O painel só abre nesta máquina.

Para conferir depois:

```bash
node ops/operacao/servico.mjs estado --raiz "<workspace>"
node ops/operacao/diagnostico.mjs --raiz "<workspace>"
```

## 8. Atualizar

Só quando a pessoa pedir.

```bash
node ops/operacao/instalar.mjs --atualizar
```

O que ele faz:
1. busca a tag `estavel` e roda `git checkout --detach estavel` no motor (nunca `git pull`);
2. `npm ci`;
3. o OpenClaw da versão fixa, se mudou;
4. a migração do banco;
5. reinicia o gateway e o painel.

No Windows ele para os cinco serviços durante a troca: o agente fica fora do ar por alguns minutos. Os serviços voltam no
fim, dando certo ou não.

Saída de quando dá certo (código 0):

```
motor: atualizado para a versão estável
se esta janela fechar antes do fim, rode node ops/operacao/instalar.mjs --atualizar de novo: ele termina a troca e liga os serviços
serviços: parados durante a troca          (só no Windows)
npm ci: ok
OpenClaw 2026.9.6: em dia
banco: migrado
serviços: gateway e painel reiniciados
```

Já em dia: `motor: já está na versão estável`, a linha do OpenClaw, e nada mais.

O `--atualizar` sai com 0 ou 1. Com 1:

| Mensagem | O que fazer |
|---|---|
| `não atualizei: offline` | Sem internet, ou o git sem o login. Peça à pessoa `gh auth status` e `gh auth setup-git` no terminal dela; rode de novo. |
| `não atualizei: sem-remoto` | A tag `estavel` não existe no GitHub. Pare e conte à pessoa. |
| `não atualizei: pausado` | Existe `<motor>/.git/brain-sync-pausado`: alguém pausou as atualizações. Pergunte à pessoa. |
| `não atualizei: espera-o-git-sync` | O git recusou o checkout, quase sempre porque um arquivo do motor foi editado. Rode `git status` e mostre à pessoa. Não descarte a mudança sem ela. |
| `o código novo já está no motor, mas a atualização parou: <motivo>. ...` ou `a atualização parou: <motivo>. ...` | Resolva o motivo (Docker fechado, rede, `o sistema não deixou trocar a pasta ...`) e rode `--atualizar` de novo. |
| `... não religou: <nomes>. Rode: node ops/operacao/servico.mjs instalar` | Rode `node ops/operacao/servico.mjs instalar --raiz "<workspace>"`. |
| `... não reiniciou: <nomes>. Rode: node ops/operacao/servico.mjs reiniciar <nomes>` | Rode esse comando com `--raiz "<workspace>"`. |
| `este comando para os serviços e está rodando de dentro de um deles ...` | Rode num terminal, não pelo chat do painel. |
| `esta instalação foi desinstalada (--desinstalar), então não atualizei nada. ...` | Rode o instalador (seção 4). Ele instala com os dados que ficaram. |
| `serviços: nenhum registrado, ...` (com código 0) | A instalação não terminou. Rode o instalador. |

### Se o terminal fechou no meio

A janela fechou, o seu processo foi morto ou o computador desligou durante o `--atualizar`:

- Rode `node ops/operacao/instalar.mjs --atualizar` de novo. Ele sabe que parou no meio, refaz o `npm ci` e o OpenClaw,
  migra e liga os serviços. Sem internet ele só religa e diz `não atualizei: offline. Os serviços foram religados`.
- Até lá, no Windows, os serviços podem estar desligados, e o gateway pode dizer `falta o OpenClaw da instalação em ...`.
- Se alguém rodar o instalador comum em vez disso, ele diz `a atualização de antes parou no meio: termino ela primeiro`
  e faz o mesmo.
- Com o `npm ci` cortado, o `node_modules` pode estar vazio. Esses comandos abrem mesmo assim.
- Não apague à mão `runtime`, `runtime.novo`, `runtime.velho` nem `estado/` dentro do motor.

## 9. Desinstalar

Só quando a pessoa pedir.

```bash
node ops/operacao/instalar.mjs --desinstalar
```

- Tira os cinco serviços.
- Apaga `~/.openclaw-revy`: as sessões do gateway e, quando o ChatGPT entrar, o login dele.
- Para o banco.
- Deixa o workspace, o volume do banco e `<motor>/estado/instalacao.json`. As conversas do painel ficam no Postgres, no
  volume.

```
serviços: removidos
OpenClaw: apaguei <casa>/.openclaw-revy
banco: parado
ficaram: <workspace>, volume revy-banco_dados e <motor>/estado/instalacao.json; para apagar também: node ops/operacao/instalar.mjs --desinstalar --apagar-dados
```

Para voltar a usar, rode o instalador: ele instala com os mesmos dados.

Para apagar os dados também, a pessoa roda **no terminal dela**:

```bash
node ops/operacao/instalar.mjs --desinstalar --apagar-dados
```

Ele lista o que vai sumir (`vai sumir: ...`) e só apaga se ela digitar `apagar`. Some o workspace, o volume do banco (todas
as conversas do painel), o `instalacao.json` e o perfil. A pasta do motor fica: ela apaga à mão, se quiser.

### O que o desinstalar apaga e o que deixa

- Só apaga o que prova ser desta instalação. A prova são os nomes anotados em `<motor>/estado/instalacao.json` na
  instalação, a config do perfil apontando para este motor e o container do banco apontando para este workspace.
- O que é de outra instalação deste computador: recusa tudo e não mexe em nada (`... é de outra instalação deste
  computador ... Desinstale por lá`).
- O que não dá para provar de quem é: deixa no lugar, diz onde está e faz o resto. Exemplos:
  `OpenClaw: <pasta> ficou, porque não dá para provar que é desta instalação; se for, apague à mão` e
  `banco: não mexi no revy-banco, porque não dá para provar que é desta instalação; ...`. Mostre à pessoa. Não apague
  você.
- O workspace só sai com `--apagar-dados`, e só se a pasta estava vazia antes da instalação. Senão sai
  `não apago <workspace>: a pasta já tinha outras coisas antes da instalação. ...`: rode o `--desinstalar` sem o
  `--apagar-dados`, e a pessoa apaga à mão o que for do brain.
- Nunca apaga o motor, a pasta pessoal, a raiz do disco nem um link. Nunca toca em `~/.openclaw` nem em outro perfil.
- Parou no meio: saem três linhas, `não terminei: <motivo>`, `já feito: ...` e
  `resolva isso e rode <comando> de novo: ele continua de onde parou`. Resolva (feche o que usa a pasta, abra o Docker) e
  rode o mesmo comando.
- `falta só apagar <workspace>: rode ... --apagar-dados`: um `--apagar-dados` anterior parou apagando o workspace. A pessoa
  roda o `--apagar-dados` de novo, no terminal dela.
- `config/cliente.json de <workspace> falta ou não diz quais são os serviços e o banco desta instalação: ...`: conserte o
  arquivo; se ele sumiu, rode o instalador, que o recria.

## 10. Avisos

Conte à pessoa antes de terminar:

- **`terminal: true`** no `<workspace>/config/cliente.json` (vem ligado) dá ao dono, pelo agente, um shell nesta máquina sem pedir o
  "sim": o agente roda comandos e lê qualquer arquivo que o usuário lê. Para desligar, ponha `"terminal": false` no
  `<workspace>/config/cliente.json` e rode `node ops/operacao/servico.mjs reiniciar gateway painel --raiz "<workspace>"`.
- **Gemini** (quando entrar): no plano grátis do AI Studio, o Google pode usar os dados para treinar os modelos dele.
