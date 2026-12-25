# O Revy Agents no Docker

*[In English](en/docker.md)*

O painel, os agentes, as rotinas, o banco e o backup, com um comando. Precisa do Docker com o Compose 2 (no Windows e no
Mac, o Docker Desktop), 4 GB de memória e 8 GB de disco.

## Subir

Na pasta do motor:

```sh
docker compose up -d           # a primeira vez monta a imagem: uns 5 minutos
docker compose logs -f revy    # o endereço que abre o painel
```

Abra o endereço da linha `para entrar, abra:` e conecte um modelo em **Configuração**. A sua conta do Claude basta para o chat e o
Desenvolvedor; o Telegram e as rotinas precisam de uma chave do OpenCode Go, que também serve para o chat. O programa do Claude é baixado na primeira subida, em segundo plano; o painel funciona enquanto isso.
Se a internet cair no meio, ela tenta de novo sozinha.

Aquele endereço abre o painel uma vez, até 15 minutos depois de subir. A primeira tela pergunta como você quer entrar: **Continuar
com Google**, **Criar conta** com email e senha, ou **Agora não**, que segue sem conta neste computador. Para entrar de novo, em
outro navegador ou mais tarde, este comando dá outro endereço, que vale 60 segundos:

```sh
docker compose exec -u root revy revy entrar
```

O `-u root` é a prova de que é você: só quem manda no Docker entra no container como root, e os agentes rodam como outro
usuário. Quem disse "Agora não" cria a senha ou liga o Google quando quiser, em **Meu perfil**. O painel também pede uma senha
quando você liga o "Age sozinho", e não abre por um endereço na internet antes de ter dono.

Para escolher antes, ponha num arquivo `.env` ao lado do `compose.yml`:

| Variável | O que é | Sem ela |
| --- | --- | --- |
| `REVY_DONO` | seu nome; vira o usuário do painel | `owner`, ou `dono` com `REVY_IDIOMA=pt` |
| `REVY_IDIOMA` | idioma do painel e dos agentes: `en` ou `pt` | `en` |
| `REVY_EMAIL` | assina o histórico do workspace | `<usuário>@revy.local` |
| `REVY_SENHA` | senha do painel, 10 caracteres ou mais | nenhuma: entra-se com o endereço acima |
| `REVY_PORTA` | porta no seu computador | `8787` |
| `REVY_PORTA_APPS` | porta dos apps que o Desenvolvedor faz | `8788` |
| `REVY_NAVEGADOR` | `0` desliga o navegador da Revy, para máquina com pouca memória | ligado |
| `TZ` | fuso do container; as rotinas usam o de Ajustes | `America/Sao_Paulo` |

As quatro primeiras só valem na primeira subida. Depois, cada pessoa troca o idioma em **Ajustes**.

## O navegador da Revy

A Revy tem um navegador próprio, e você o vê e usa no painel, no menu do seu nome, em **Tela**. Entre ali nos sites em que
ela deve trabalhar: os logins ficam guardados e valem para todos os agentes. É um navegador só, então quem mexe na Tela
enquanto um agente navega divide a página com ele.

Quem entra no painel como dono usa esses logins. Prefira contas que você emprestaria a um assistente.

Os agentes não abrem o painel no navegador, para nenhum aprovar a própria ação.

## O agente Desenvolvedor

Em **Configuração › GitHub**, clique em **Entrar no GitHub** e cole o código na página que abre. Com o Claude também
conectado, o Desenvolvedor baixa um repositório, trabalha numa cópia separada e abre o PR com a sua conta.

O código dele roda dentro do container, com o alcance descrito logo abaixo. A imagem traz Node 24, Python 3 e git. Um projeto em outra linguagem ele lê e edita, mas só testa se você a
puser na imagem.

### Abrir os apps que o Desenvolvedor faz

Quando a tarefa entra na main, o cartão verde do chat ganha o botão **Abrir o app**. O Revy Agents liga o app e o abre numa aba, com
o login de exemplo quando há um. Fica um aberto por vez, e ele fecha sozinho depois de 30 minutos sem uso. O que você gravar nele
continua lá na próxima vez.

O app abre num endereço separado do painel, e o painel não passa o seu login a ele:

| Onde o Revy Agents está | O que fazer |
| --- | --- |
| Neste computador | nada: abre na porta 8788. Se outro programa já a usa, ponha `REVY_PORTA_APPS=8790` no `.env` e rode `docker compose up -d` |
| Num servidor com endereço `.sslip.io` | nada: abre em `app.<endereço>` |
| Num servidor com domínio seu e o certificado do próprio Revy Agents | crie um registro `A` de `app.painel.exemplo.com.br` para o mesmo IP e rode `docker compose restart revy` |
| Atrás do Cloudflare Tunnel | os três passos abaixo |
| Num servidor que você abre por SSH | leve também a porta 8788 no túnel: `ssh -L 8787:127.0.0.1:8787 -L 8788:127.0.0.1:8788 usuario@sua-vps` |

No Cloudflare Tunnel:

1. No mesmo túnel do painel, crie outro endereço público, como `painel-app.exemplo.com.br`, para `http://localhost:8788`. Prefira um
   nome de um nível só: o certificado gratuito da Cloudflare não cobre `app.painel.exemplo.com.br`.
2. Se o painel tem uma aplicação do Access, ponha esse nome na mesma aplicação.
3. No `.env`, `REVY_DOMINIO_APPS=painel-app.exemplo.com.br`, e depois `docker compose up -d`. Numa instalação sem Docker, a linha é
   `PAINEL_APPS_DOMINIO=painel-app.exemplo.com.br`, no `.env` do workspace, e quem reinicia é o serviço do painel.

Só abre o app quem o abriu pelo painel: o endereço sozinho mostra um aviso. Quem tem conta no painel mas não é o dono não vê o botão.
O app roda com o mesmo alcance do Desenvolvedor, descrito logo abaixo.

Neste computador, o endereço separado protege de engano, não de um app feito para roubar. O navegador manda os cookies de `localhost`
a qualquer porta dele, e um app assim pode levar a aba até a própria porta e receber o login do painel. Não abra aqui um app em que
você não confia. Num servidor com endereço próprio para os apps, a página do app não alcança o login.

A aba que ficou aberta de um app anterior consegue ler o app que você abrir depois. Feche-a antes, se um não deve ver o outro.

## O que os agentes alcançam

No Docker o terminal dos agentes nasce **ligado**. Quem tem terminal roda comandos dentro do container **sem pedir o seu
"sim"**. O "sim" vale para as ferramentas dos aplicativos conectados (mandar e-mail, criar evento); um comando que faça a mesma
coisa por outro caminho não passa por ele.

Agente com terminal alcança tudo o que o servidor alcança. Por isso o "Age sozinho", o "sim" e a entrada do painel não são barreira
contra ele: evitam engano, não seguram quem roda comandos. Ele não consegue pedir um endereço de entrada, mas pode mudar os
arquivos do painel, que são do mesmo usuário. Se isso preocupa, desligue o terminal (abaixo).

| Quem | Terminal |
| --- | --- |
| A sua Revy | sim, em toda conversa, no Telegram também |
| O Claude, no chat de qualquer agente seu | sim. Ele também edita arquivos e faz commit; o Revy Agents envia o resultado para a branch principal dos seus repositórios privados, ou abre um PR rascunho quando não dá |
| O Desenvolvedor | sim, em cada etapa do card |
| Os outros agentes que você cria, sem o Claude | não |
| Colaboradores | nunca, nem navegador |

Um comando alcança:

- a pasta da Revy (`/home/revy`): memória, conversas, o `.env` com as chaves, os logins do Claude, do GitHub e do navegador;
- os backups (`/backups`), a senha do banco e o próprio banco;
- a internet e, pela rede, outros serviços do seu computador e da sua casa. No Docker Desktop isso inclui o que só escuta em
  `127.0.0.1`.

Não alcança as pastas do seu computador nem o controle do Docker: nada disso é montado no container, que roda sem root.

Para desligar:

```sh
docker compose exec revy revy terminal desligar    # ligar, para voltar
docker compose restart revy
```

Sem terminal, a sua Revy continua com as ferramentas, o navegador e o Telegram, mas só lê e grava arquivos na área dela; o
Claude sai do chat e o Desenvolvedor não roda. Precisa então da chave do OpenCode Go para conversar.

## Ver com dados fictícios

```sh
REVY_DEMO=1 REVY_PORTA=8797 REVY_PORTA_APPS=8798 docker compose -p revy-demo up -d
docker compose -p revy-demo logs -f revy
```

No PowerShell do Windows:

```powershell
$env:REVY_DEMO="1"; $env:REVY_PORTA="8797"; $env:REVY_PORTA_APPS="8798"; docker compose -p revy-demo up -d
Remove-Item Env:REVY_DEMO, Env:REVY_PORTA, Env:REVY_PORTA_APPS    # senão a sua Revy subiria como demo neste terminal
docker compose -p revy-demo logs -f revy
```

É uma instalação à parte, em http://localhost:8797, com a história de [`demo.md`](demo.md). Para apagar só ela:
`docker compose -p revy-demo down -v`.

## Numa VPS

Num servidor novo, uma linha instala tudo, já com HTTPS e a tela de criar conta: [instalar.md](instalar.md). O resto desta seção é
para quem prefere fazer à mão.

O painel só atende o próprio computador. Do seu, abra um túnel e use http://localhost:8787:

```sh
ssh -L 8787:127.0.0.1:8787 usuario@sua-vps
```

Não troque o `127.0.0.1` do `compose.yml` para abrir a porta na internet: sem HTTPS, a senha passa aberta.

## Um endereço seu, com HTTPS

Para abrir do celular, sem o túnel SSH. Quem entra no painel como dono tem um terminal dentro do container e as contas que
você conectou, então escolha com calma quem fica na porta.

### Pelo Cloudflare Tunnel (recomendado)

Nenhuma porta fica aberta na sua máquina, funciona também num computador de casa, e o Cloudflare Access pede um login antes
de alguém chegar à tela de senha. Precisa de um domínio na Cloudflare.

1. No painel Zero Trust da Cloudflare, crie uma aplicação do Access para `painel.exemplo.com.br` que só aceite o seu
   e-mail. Faça antes do túnel, para o endereço já nascer protegido.
2. Crie um túnel, copie o token e aponte o endereço público `painel.exemplo.com.br` para `http://localhost:8787`.
3. No `.env`, ao lado do `compose.yml`, e depois `docker compose up -d`:

```sh
REVY_DOMINIO=painel.exemplo.com.br
TUNNEL_TOKEN=<o token>
```

Um token, uma instalação: com o mesmo token em duas, a Cloudflare divide as visitas entre elas. Se este terminal já tem um
`TUNNEL_TOKEN` no ambiente, é ele que vale, e não o do `.env`.

### Direto na VPS

O Revy Agents tira e renova o certificado sozinho. **A senha do painel é a única tranca entre a internet e tudo o que está
nele**: use uma longa que só exista aqui. Senha errada demais bloqueia quem tentou, e o
navegador em que você já entrou continua entrando.

1. No seu domínio, crie um registro `A` de `painel.exemplo.com.br` para o IP da VPS, sem o `AAAA`: por IPv6 o Docker
   costuma esconder o endereço de quem acessa, e um bloqueio valeria para todo mundo.
2. Libere as portas 80 e 443 no firewall do provedor.
3. No `.env`, e depois `docker compose up -d`:

```sh
REVY_DOMINIO=painel.exemplo.com.br
COMPOSE_FILE=compose.yml:compose.dominio.yml
```

Uma instalação ainda sem senha mostra nesse endereço só a tela **Criar conta**, que pede o código de instalação. Ele está em
`docker compose logs revy`, vale 24 horas e morre quando a conta nasce. Para outro:
`docker compose exec -u root revy revy entrar --codigo`.

Se não abrir em dois minutos, o motivo está no registro:
`docker compose exec revy revy registro dominio` (no túnel, `tunel`).

Nos dois jeitos, http://localhost:8787 continua valendo na própria máquina. Para tirar o endereço, apague as linhas do
`.env` e rode `docker compose up -d`.

### Entrar com Google (opcional)

Clique em **Continuar com Google** ao criar a conta, ou ligue depois em **Meu perfil, Google**. Não há nada a configurar. Quem abre
o painel é a conta que você ligou, e nenhuma outra. Com uma senha criada, os dois jeitos valem.

O Google só devolve a pessoa para um endereço cadastrado, então a ida e a volta passam por `entrar.revyapp.com.br`, um endereço
nosso que entrega o resultado ao seu painel e não guarda nada ([o código](../entrar/README.md)). Na primeira vez num painel com
domínio, ele mostra o endereço para onde você vai. Quem confere se o login é verdadeiro é o seu painel, pela assinatura do Google.
Para usar o seu próprio endereço, preencha `REVY_GOOGLE_ENTRADA` e `REVY_GOOGLE_CLIENTE` no `.env`.

## Dia a dia

```sh
docker compose stop             # para; os dados ficam
docker compose up -d            # liga
ops/docker/atualizar.sh         # atualiza (abaixo)
docker compose exec revy revy registro gateway   # as últimas linhas de um serviço: gateway, painel, timer, backup
```

`docker compose down` também não apaga nada. **`docker compose down -v` apaga tudo**, inclusive os backups.

## Atualizar

No Linux e no Mac, na pasta do motor:

```sh
ops/docker/atualizar.sh
```

Ele traz o código, monta a imagem nova, guarda um backup, troca os containers e espera o Revy Agents responder. Se algo falha antes
da troca, a versão de antes continua de pé. Se a versão nova não ficar de pé, ele diz onde ver o motivo; o backup de antes
está no volume `backups`, e a rodada seguinte instala o conserto assim que ele sair. A troca interrompe o que os agentes
estiverem fazendo.

Para atualizar sozinha toda madrugada, rode `crontab -e` e ponha esta linha, com a pasta certa. Sem versão nova, nada
reinicia; com o Revy Agents parado, ele não mexe em nada.

```
30 4 * * * /home/voce/revy/ops/docker/atualizar.sh >> "$HOME/revy-atualizar.log" 2>&1
```

No Windows, faça à mão: `docker compose exec revy revy backup` e depois `git pull` e `docker compose up -d --build`.

Montar a imagem a cada versão ocupa disco. De vez em quando, `docker builder prune` apaga as sobras de montagem, inclusive
as de outros projetos seus.

## Backup

Um por dia, cifrado, no volume `backups`: workspace, banco, conversas e logins. Se o dia já tem o seu, o que você pede ou o
que a atualização faz vai para uma pasta `extra-<data e hora>`, sem cobrir o primeiro; ficam os 5 últimos. O backup mora no mesmo computador, então copie
para outro lugar, junto com a chave. Sem a chave, o backup não abre.

```sh
docker compose exec revy revy chave          # guarde num gerenciador de senhas
docker compose exec revy revy backup         # um agora, sem esperar o do dia
docker compose cp revy:/backups/. ./backups  # copia para esta pasta
```

## Restaurar, ou mudar de computador

No computador novo, com a pasta do motor e o arquivo em `./backups`:

```sh
docker compose stop revy        # se ela já estiver de pé aqui
chmod a+r backups/*.gbb         # só no Linux: o Revy Agents lê o arquivo como outro usuário
docker compose run --rm -v "$PWD/backups:/entrada:ro" revy restaurar /entrada/<arquivo>.tgz.gbb
docker compose up -d
```

No Windows, use o PowerShell, sem a linha do `chmod`. No Git Bash, rode antes `export MSYS_NO_PATHCONV=1`: sem isso ele troca
`/entrada` por uma pasta do Windows, e o Revy Agents responde que não achou o arquivo.

Ela pede a chave. O usuário e a senha do painel voltam a ser os do backup. Se já existe uma instalação aqui, o comando
recusa; com `--substituir` no fim, ele guarda um backup do que havia e põe o outro no lugar. A primeira subida depois
disso demora uns minutos a mais.

## A imagem pronta

Não há uma imagem pronta para baixar: ela leva o Chrome, que [não pode ser redistribuído](../THIRD_PARTY_NOTICES.md#docker-image). Por
isso o `docker compose up` monta a imagem no seu computador, em PC comum ou ARM (Mac com chip da Apple, VPS ARM).

Se você tem várias máquinas, pode montar uma vez e guardar num registro só seu. Esta linha no `.env` faz o Compose e o `atualizar.sh`
baixarem de lá em vez de montar:

```sh
REVY_IMAGEM=<o seu registro>/revy:latest
```

Com ela, no Windows, a atualização é `git pull`, `docker compose pull` e `docker compose up -d`.
