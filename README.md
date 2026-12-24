<h1 align="center">
  <img src="site/publico/personagens/revy.png" alt="" width="132"><br>
  Revy Agents
</h1>

<p align="center">
  <strong>An assistant for your day, a team of agents for your company and a software factory.</strong><br>
  Open source, on your own computer, and simple enough to use without a manual.
</p>

<p align="center">
  <a href="#install"><strong>Install</strong></a>
  &nbsp; · &nbsp;
  <a href="#try-it-with-made-up-data">Try the demo</a>
  &nbsp; · &nbsp;
  <a href="https://revy-agents.g-cherubini.workers.dev">Website</a>
  &nbsp; · &nbsp;
  <a href="https://github.com/gacherubini/revy-agents/discussions">Discussions</a>
  &nbsp; · &nbsp;
  <a href="README.pt.md">Português</a>
</p>

<p align="center">
  <img src="docs/midia/revy.gif" alt="Revy Agents: the team, a chat about the day, the routines calendar and a new agent" width="900">
</p>

> [!WARNING]
> On Docker, the agents have a shell and it doesn't ask. Your “yes” covers the apps you connect, not commands inside the
> container. [What a command can reach](#security), and how to turn it off.

## What works

- **Simple to use.** You talk to it. Creating an agent is choosing a template or describing the job, and the screens show one
  thing at a time.
- **Agents with a job.** Create one for finance, one for support, one for your diet. Each has its own accounts, memory and
  character, and they can ask each other for help.
- **Routines.** “Every day at 8, summarize my email.” “When someone opens a PR in this repo, review it.” A calendar shows
  what ran, what failed and what comes next.
- **Memory you can read.** What it learns about you is kept in Markdown files, in a folder that is yours.
- **Any model you have.** Claude with your Pro or Max plan, or DeepSeek and others through OpenCode. Pick the model
  and the effort for each agent.
- **You choose how much it does alone.** Out of the box, an agent asks before it sends an email, creates an event or opens a
  PR. Turn on “Acts on its own” for the ones you trust: they still ask before spending money, deleting something for good or
  touching passwords and access.
- **Connected apps.** Gmail, Calendar, Drive, GitHub, WhatsApp, any MCP server and a browser of its own.
- **More than one person.** One owner and as many people as you want, each with a private area.
- **A spending limit.** Calls per turn, and money per person per day.

The dashboard and the agents speak English and Portuguese.

## Your software factory

Ask for a feature the way you would ask a person. A team of agents takes it from the request to a pull request in your repository:

1. The **PM** understands the request, asks what is missing and writes a plan. You approve it.
2. The **Designer** draws the screen, when there is one, and the **Dev** writes the code and the tests.
3. The **Reviewer** reads the change and checks its security. The **QA** uses it like a person would. What fails goes back to the Dev.
4. The PR waits for you. You decide what goes to main.

<p align="center">
  <img src="docs/midia/software-factory.gif" alt="Four requests in the chat, the plan to approve, the board with one column per agent and the finished pull request" width="900"><br>
  <sub>A real run in a sample shop. The waits are sped up.</sub>
</p>

Send as many tasks as you like: they line up, and the board shows who has each one. Ask in the chat why one is taking long, and
the Developer looks it up and answers. It works in any repository you connect, and on the Claude plan you already pay for.

## Install

You need Git, Docker with Compose 2 (keep Docker Desktop running on Windows and Mac), 4 GB of memory, 8 GB of free disk and
a model:

- a **Claude account** (Pro or Max) is enough for the chat in the dashboard and for the Developer;
- an **OpenCode Go key** is enough for the chat too, and it is what Telegram and routines run on.

Either one gets you started. Composio and GitHub, the other two steps in Settings, can wait.

```sh
git clone https://github.com/gacherubini/revy-agents.git
cd revy-agents
docker compose up -d           # the first time builds the image: about 5 minutes
docker compose logs -f revy    # the address that opens the dashboard. Ctrl+C leaves the log
```

Open the address in the line `to sign in, open:` and connect the model in **Settings**. There is no password on your computer.

### Try it with made-up data

```sh
REVY_DEMO=1 REVY_PORTA=8788 docker compose -p revy-demo up -d
```

In PowerShell, on Windows:

```powershell
$env:REVY_DEMO="1"; $env:REVY_PORTA="8788"; docker compose -p revy-demo up -d
Remove-Item Env:REVY_DEMO, Env:REVY_PORTA
```

It runs next to your own Revy. To delete it: `docker compose -p revy-demo down -v`.

### Desktop app

The installers are in [revy-releases](https://github.com/gacherubini/revy-releases/releases/latest). They aren't signed yet, so
the system warns you the first time.

| | Runs on this computer | Opens a Revy Agents on your server |
| --- | --- | --- |
| Windows | Yes | Yes |
| Mac | Use Docker for now; the app is being tested | Yes |
| Linux | Use Docker | Use the browser |

To keep it on all the time, one line installs it on a new Ubuntu server, with HTTPS: [docs/en/instalar.md](docs/en/instalar.md) has
the three ways to run it, with prices.

Updating, backups, a VPS by hand and your own domain with HTTPS are in [docs/en/docker.md](docs/en/docker.md). To install straight on
your computer, point your code agent at [docs/en/install.md](docs/en/install.md) (in Portuguese, [INSTALAR.md](INSTALAR.md)).

## How it works

```
Telegram / dashboard ──► gateway (OpenClaw) ──► agent ──► tools
                                                  │       (brain MCP, Composio, browser, your MCPs)
                                                  ▼
                                      effect outside the chat?
                                          │            │
                                         no           yes ──► asks for your "yes" ──► you approve ──► runs
                                          ▼
                                       answers
```

- **Engine** (this repo): gateway, MCP servers, dashboard, timer and approvals.
- **Workspace** (a folder on your computer): memory, people, skills, projects and `.env`. Revy Agents creates it on the first start.
  Backing it up to a private repo of yours is optional.

It is Node 24 with no build step, Postgres, OpenClaw and MCP, with plain HTML, CSS and JS in the dashboard. More in
[docs/en/arquitetura.md](docs/en/arquitetura.md).

The code, comments and commit history of concepts use Portuguese names, like `esteira` for pipeline. The
[glossary](docs/en/glossario.md) translates them.

## Security

The permission model is in [docs/en/arquitetura.md](docs/en/arquitetura.md#permission-model). Found a
vulnerability? Follow [SECURITY.md](SECURITY.md) and don't open a public issue.

**On Docker, the agents have a shell, and it doesn't ask.** Your Revy, Claude in the chat and the Developer run commands inside
the container without waiting for your "yes", which covers the tools of your connected apps. A command can reach everything in
the container: Revy's files and keys, the sessions you signed in to, the backups, the internet and the network services of
your computer. It can't reach your computer's folders. Turn it off with `docker compose exec revy revy terminal desligar`
and `docker compose restart revy`; what changes is in
[What the agents can reach](docs/en/docker.md#what-the-agents-can-reach).

## Privacy

Revy Agents has no telemetry and no server of ours that receives your data. What the agents send to the model and to the apps you connect
is in the [privacy policy](PRIVACY.md).

## Code signing policy

The installers aren't signed yet. We asked the SignPath Foundation to sign the Windows one, and the request is under review. Once
it is approved, this applies to every signed version:

> Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- **Committers and reviewers:** [@gacherubini](https://github.com/gacherubini). Changes from anyone else come in as a pull
  request and are reviewed before they are merged.
- **Approver:** [@gacherubini](https://github.com/gacherubini), who approves the signing of each release by hand.
- **What is signed:** only what is built from this repository by
  [GitHub Actions](https://github.com/gacherubini/revy-agents/blob/main/.github/workflows/desktop-release.yml). Programs from others that
  come in the installer keep the signature of who makes them.
- **Privacy:** [privacy policy](PRIVACY.md).

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). What comes from others, and under which license, is in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The names "Revy Agents" and "Revy" aren't part of the license: forks need another name.
