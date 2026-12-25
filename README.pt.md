<h1 align="center">
  <img src="site/publico/personagens/revy.png" alt="" width="132"><br>
  Revy Agents
</h1>

<p align="center">
  <strong>Um assistente para o seu dia, um time de agentes para a sua empresa e uma software factory.</strong><br>
  Código aberto, no seu computador, e simples de usar sem manual.
</p>

<p align="center">
  <a href="#instalar"><strong>Instalar</strong></a>
  &nbsp; · &nbsp;
  <a href="#experimentar-com-dados-inventados">Ver a demo</a>
  &nbsp; · &nbsp;
  <a href="https://revyapp.com.br">Site</a>
  &nbsp; · &nbsp;
  <a href="https://github.com/gacherubini/revy-agents/discussions">Discussões</a>
  &nbsp; · &nbsp;
  <a href="README.md">English</a>
</p>

<p align="center">
  <img src="docs/midia/revy.gif" alt="Revy Agents: a equipe, uma conversa sobre o dia, o calendário de rotinas e um agente novo" width="900">
</p>

> [!WARNING]
> No Docker, os agentes têm um terminal, e ele não pergunta. O seu “sim” vale para os apps que você conecta, não para comandos
> dentro do container. [O que um comando alcança](#segurança), e como desligar.

## O que já funciona

- **Simples de usar.** É só conversar. Criar um agente é escolher um modelo ou descrever o trabalho, e as telas mostram uma coisa
  por vez.
- **Agentes com um trabalho.** Crie um para as finanças, um para o atendimento, um para a sua dieta. Cada um tem as suas
  contas, a sua memória e o seu personagem, e um pode pedir ajuda ao outro.
- **Rotinas.** “Todo dia às 8, resuma o meu email.” “Quando abrirem uma PR neste repo, revise.” Um calendário mostra o que
  rodou, o que falhou e o que vem depois.
- **Memória que dá para ler.** O que ele aprende sobre você fica em arquivos Markdown, numa pasta que é sua.
- **O modelo que você tiver.** Claude com o seu plano Pro ou Max, ou o DeepSeek e outros pelo OpenCode. Escolha o
  modelo e o esforço de cada agente.
- **Você escolhe quanto ele faz sozinho.** De fábrica, um agente pergunta antes de mandar um email, criar um evento ou abrir
  uma PR. Ligue “Age sozinho” nos que você confia: eles ainda perguntam antes de gastar dinheiro, apagar algo para sempre ou
  mexer em senha e acesso.
- **Apps conectados.** Gmail, Agenda, Drive, GitHub, WhatsApp, qualquer servidor MCP e um navegador só dele.
- **Mais de uma pessoa.** Um dono e quantas pessoas você quiser, cada uma com uma área particular.
- **Limite de gasto.** Chamadas por vez, e dinheiro por pessoa por dia.

O painel e os agentes falam português e inglês. O app de computador e o Docker começam em inglês. No app,
troque para português na primeira tela; cada pessoa também troca o dela em **Ajustes**.

## A sua software factory

Uma fábrica de software feita de agentes. Peça uma mudança como pediria a uma pessoa, e o time leva do pedido até a pull request no
seu repositório:

1. O **PM** entende o pedido, pergunta o que falta e escreve um plano. Você aprova.
2. O **Designer** desenha a tela, quando tem uma, e o **Dev** escreve o código e os testes.
3. O **Reviewer** lê a mudança e confere a segurança. O **QA** usa como uma pessoa usaria. O que falha volta para o Dev.
4. A PR espera você. Quem decide o que vai para a main é você.
5. Depois que entra na main, **Abrir o app** liga o resultado no seu computador, para você experimentar.

<p align="center">
  <img src="docs/midia/software-factory.gif" alt="Quatro pedidos no chat, o plano para aprovar, o quadro com uma coluna por agente e a pull request pronta" width="900"><br>
  <sub>Uma rodada de verdade, numa loja de exemplo. As esperas estão aceleradas.</sub>
</p>

Mande quantas tarefas quiser: elas entram na fila, e o quadro mostra com quem está cada uma. Pergunte no chat por que uma está
demorando, e o Desenvolvedor consulta e responde. Funciona em qualquer repositório que você conectar, com o plano do Claude que
você já paga.

## Instalar

Você precisa de Git, Docker com Compose 2 (no Windows e no Mac, deixe o Docker Desktop aberto), 4 GB de memória, 8 GB livres
no disco e um modelo:

- uma **conta do Claude** (Pro ou Max) basta para o chat no painel e para o Desenvolvedor;
- uma **chave do OpenCode Go** também basta para o chat, e é nela que rodam o Telegram e as rotinas.

Com uma das duas já dá para começar. A Composio e o GitHub, os outros dois passos da Configuração, podem ficar para depois.

```sh
git clone https://github.com/gacherubini/revy-agents.git
cd revy-agents
echo "REVY_IDIOMA=pt" >> .env  # painel em português
docker compose up -d           # a primeira vez monta a imagem: uns 5 minutos
docker compose logs -f revy    # o endereço que abre o painel. Ctrl+C sai do log
```

No PowerShell do Windows, troque a linha do `echo` por `Set-Content .env "REVY_IDIOMA=pt"`: o `>>` dele grava o arquivo num
formato que o Docker não lê.

Abra o endereço da linha `para entrar, abra:` e conecte o modelo em **Configuração**. No seu computador não há senha.

### Experimentar com dados inventados

```sh
REVY_DEMO=1 REVY_IDIOMA=pt REVY_PORTA=8797 REVY_PORTA_APPS=8798 docker compose -p revy-demo up -d
```

No PowerShell do Windows:

```powershell
$env:REVY_DEMO="1"; $env:REVY_IDIOMA="pt"; $env:REVY_PORTA="8797"; $env:REVY_PORTA_APPS="8798"; docker compose -p revy-demo up -d
Remove-Item Env:REVY_DEMO, Env:REVY_IDIOMA, Env:REVY_PORTA, Env:REVY_PORTA_APPS
```

`docker compose -p revy-demo logs -f revy` mostra o endereço para abrir. Ela roda ao lado da sua Revy. Para apagar: `docker compose -p revy-demo down -v`.

### App de computador

Os instaladores estão em [revy-releases](https://github.com/gacherubini/revy-releases/releases/latest). Ainda não são assinados,
então o sistema avisa na primeira vez.

| | Roda neste computador | Abre um Revy Agents no seu servidor |
| --- | --- | --- |
| Windows | Sim | Sim |
| Mac | Sim, com chip Apple ou Intel | Sim |
| Linux | Use o Docker | Use o navegador |

Para instalar direto no computador, sem Docker, aponte o seu agente de código para o [INSTALAR.md](INSTALAR.md).

Para ficar ligado o tempo todo, uma linha instala num servidor Ubuntu novo, com HTTPS: os três jeitos de rodar, com preço, estão em
[docs/instalar.md](docs/instalar.md).

Atualizar, backup, VPS à mão e endereço próprio com HTTPS estão em [docs/docker.md](docs/docker.md). O funcionamento está em
[docs/arquitetura.md](docs/arquitetura.md), e o vocabulário do código em [docs/glossario.md](docs/glossario.md).

## Segurança

**No Docker, os agentes têm um terminal, e ele não pede licença.** A sua Revy, o Claude no chat e o Desenvolvedor rodam comandos
dentro do container sem esperar o seu "sim", que vale para as ferramentas dos aplicativos conectados. Um comando alcança tudo o
que está ali: os arquivos e as chaves da Revy, os logins que você fez, os backups, a internet e os serviços de rede do seu
computador. As pastas do seu computador, não. Para desligar: `docker compose exec revy revy terminal desligar` e
`docker compose restart revy`. O que muda está em [O que os agentes alcançam](docs/docker.md#o-que-os-agentes-alcançam).

Achou uma falha? Siga o [SECURITY.md](SECURITY.md) e não abra issue pública.

## Privacidade

O Revy Agents não tem telemetria. O "Continuar com Google" é opcional e passa por um endereço nosso que não guarda nada. Isso, e o que os
agentes mandam para o modelo e para os apps que você conecta, está na [política de privacidade](PRIVACY.pt.md).

## Aviso ao abrir o instalador

Os instaladores ainda não são assinados. Por isso, na primeira vez, o Windows e o macOS avisam que não conhecem quem publicou.
[Como abrir](INSTALAR.md#12-sem-terminal-o-app-revy-agents). Quem monta os instaladores é o
[GitHub Actions](https://github.com/gacherubini/revy-agents/blob/main/.github/workflows/desktop-release.yml), a partir deste repo.

## Contribuir

Comece pelo [CONTRIBUTING.md](CONTRIBUTING.md), em inglês. Issues e PRs podem ser em português.

## Licença

[MIT](LICENSE). O que vem de outros projetos, e com que licença, está em [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Os nomes "Revy Agents" e "Revy" não fazem parte da licença: forks usam outro nome.
