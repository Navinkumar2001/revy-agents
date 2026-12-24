# Install Revy Agents on this computer

[Português](../../INSTALAR.md)

This file is for a code agent (Claude Code, Codex or similar) to follow on someone else's computer.
Follow the sections in order. Each step says what to run, what the output means and where to stop so the person can act.
The easiest way to try Revy is Docker: see [docker.md](docker.md). This guide installs it straight on the machine.

In the commands, `<motor>` is the folder of the clone (`revy-agents`) and `<workspace>` is the data folder (`~/brain`, if
nobody chose another). Run everything from inside `<motor>`. The installer prints in the installation's
language, English unless `REVY_IDIOMA=pt`; the messages quoted here are the English ones. Commands and options keep their
Portuguese names (`senha` is password, `atualizar` is update), and so does the output of `diagnostico.mjs`.

## Before you start: rules

- Never type, read, ask for in the chat or print a password, a key or a token.
- Never edit the workspace's `.env` and never show what is in it. Only the installer and `modelos.mjs chave` write to it.
- Never run `sudo` yourself: it asks for the system password. Every `sudo` command goes to the person's own terminal.
- As administrator, only the installer of a prerequisite (section 2) that the person approved.
- Never touch `~/.openclaw` (the default OpenClaw), another `~/.openclaw-*` folder or an `openclaw` installed on the system.
- Don't edit the engine's files. A changed file there blocks `--atualizar`.
- `--atualizar` (update), `--desinstalar` (uninstall) and `--apagar-dados` (erase data) only when the person asks.
- A message you don't understand: show it to the person as it came and stop. The installer's messages carry no secrets.

### Steps only the person takes

These ask for a password, a key, a login or a typed confirmation, without showing it:
- `gh auth login` (section 3);
- `node ops/operacao/instalar.mjs senha` (section 5);
- `node ops/agente/modelos.mjs chave ...` (section 6);
- `node ops/operacao/instalar.mjs --desinstalar --apagar-dados` (section 9);
- every command with `sudo` (section 2).

For these, ask the person to open a terminal of their own (PowerShell or Windows Terminal on Windows; Terminal on macOS and
Linux), go to the engine's folder (`cd <motor>`), run the command and type there. They tell you when it's done.

Claude Code's `!`, a pipe or `echo ... |` won't do. The command sees there is no terminal, exits with code 2 and saves
nothing. And whatever was typed would stay in the chat.

### How long your commands may take

The first time, the installer downloads OpenClaw from npm and the Postgres image (`docker pull`, with no progress bar), and
waits for the gateway to be ready (1 to 2 minutes, 4 at most). The total easily passes 10 minutes. Claude Code cuts a
command at 2 minutes by default.

- Run it in the background and read the output when it ends (in Claude Code, `run_in_background`), or give it the longest
  limit your tool has.
- Don't kill the process halfway. If it gets cut anyway, run the same command again: it picks up where it stopped.
- The same goes for `npm ci` and `--atualizar`.

### Another installation on the same computer

Look only at the names of the shell's `BRAIN_*` variables, never the values (there may be a password in them):

```powershell
Get-ChildItem Env:BRAIN_* | Select-Object -ExpandProperty Name
```

```bash
env | cut -d= -f1 | grep '^BRAIN_'
```

The installer ignores them; `servico.mjs`, `diagnostico.mjs` and `modelos.mjs` don't. So:
- always pass `--raiz "<workspace>"` to `servico.mjs` and `diagnostico.mjs`;
- if `BRAIN_WORKSPACE` or `BRAIN_RAIZ` showed up, the person removes both in their terminal before `modelos.mjs chave`:
  `Remove-Item Env:BRAIN_WORKSPACE, Env:BRAIN_RAIZ -ErrorAction SilentlyContinue` in PowerShell,
  `unset BRAIN_WORKSPACE BRAIN_RAIZ` in bash. It only affects that terminal.

## 1. What it is and what gets installed

Revy is an AI agent that knows its owner, reads their systems and asks for a yes before acting outside.

| What | Where |
|---|---|
| The engine (the code) | `<motor>`, the clone's folder |
| The workspace (the person's data, a git repository, `.env`) | `~/brain`, or the `--workspace` folder |
| An OpenClaw just for this engine, at a fixed version | `<motor>/runtime` (nothing global) |
| OpenClaw's `revy` profile (the gateway's sessions) | `~/.openclaw-revy` |
| The Postgres database, in Docker | container `revy-banco-banco-1`, volume `revy-banco_dados`, port 5434 or the next free one |
| Services `revy-gateway`, `revy-painel`, `revy-timer`, `revy-timer-lento`, `revy-vigia` | Task Scheduler on Windows, launchd on macOS, the user's systemd on Linux |
| Service `revy-whatsapp-pessoal`, registered but stopped | Only starts when the person connects their own WhatsApp in Connections ([whatsapp-pessoal.md](whatsapp-pessoal.md)) |
| The dashboard | `http://127.0.0.1:<port>` (8787 or the next free one), on this machine only |
| The apps the Developer builds, when you press **Open the app** | the dashboard's port + 1, on this machine only; if it is taken, `PAINEL_APPS_PORT` in the workspace's `.env` |

The gateway uses port 18800 or the next free one. On Windows the services run while the person is signed in.

Telegram comes later: the bot's token and the owner's account are connected from the dashboard (Revy's Configure screen), and
so is WhatsApp. This installation turns on neither.

## 2. Prerequisites

Node 24 (24.16 or later, below 25), npm, Git, Git Bash (Windows), Docker running, `gh` (GitHub CLI) and, on Linux, the
user's linger. The installer checks all of them except `gh`. If something is missing, it stops with code `10` and prints one
`falta <item>: <how to install>` line ("missing") for each.

Before installing anything, show the person the command and wait for their go-ahead. After installing, open a new terminal:
that's where the PATH changes. If you still can't see the command, ask the person to restart the agent.

**Windows** (PowerShell; winget may open a permission window for the person to accept):

```powershell
winget install --id Git.Git -e
winget install --id GitHub.cli -e
winget install --id Docker.DockerDesktop -e
```

- Git for Windows brings Git Bash. Docker Desktop may ask for a restart; afterwards, open it once and accept the terms.
- Node 24: the `.msi` installer at https://nodejs.org/dist/latest-v24.x/. It has to be 24, not the newest.

**macOS** (Homebrew):

```bash
brew install git gh
brew install --cask docker-desktop
```

- Node 24 through nvm (https://github.com/nvm-sh/nvm, the install command is in its README) and `nvm install 24`.
  Open Docker Desktop once and accept the terms.

**Linux** (Debian and Ubuntu). Anything with `sudo` goes in the person's terminal:

- Git: `sudo apt install git`, in their terminal.
- `gh`: from cli.github.com's official repository, with the commands in the "Debian" section of
  https://github.com/cli/cli/blob/trunk/docs/install_linux.md, in their terminal. Don't use the distribution's `gh`:
  versions 2.45 and 2.46 that come with it no longer work with GitHub.
- Docker Engine from the official guide, https://docs.docker.com/engine/install/, in their terminal.
- Node 24 through nvm, as on macOS (no `sudo`; you can run this one).

After Docker, these three, in the person's terminal:

```bash
sudo usermod -aG docker $USER        # docker without sudo; takes effect after signing out and in again
sudo systemctl enable --now docker   # Docker starts at boot
loginctl enable-linger $USER         # services run with no open session; may ask for the password
```

**Docker starting at sign-in.** On Windows and macOS: Docker Desktop, Settings, General, turn on "Start Docker Desktop when
you sign in to your computer". On Linux, the `systemctl enable` above takes care of it. Without this, the database doesn't
come back after a restart.

**Node through nvm.** The services keep the path of the Node that ran the installer. Don't uninstall that version later.

To check: `node --version`, `git --version`, `gh --version` and `docker info --format "{{.ServerVersion}}"` (a number; an
error means Docker is closed).

## 3. Clone

Signing in happens in the person's terminal. It opens the browser, and you don't see the token:

```bash
gh auth login
gh auth setup-git
```

`gh auth setup-git` lets git use that sign-in. Without it, `--atualizar` can't fetch the new version.

Clone into a folder outside OneDrive, Dropbox and iCloud (syncing holds files and gets in the way of replacing OpenClaw).
The home folder is fine.

```bash
gh repo clone gacherubini/revy-agents
cd revy-agents
git checkout --detach estavel
npm ci
```

- It worked: `git checkout` ends with `HEAD is now at ...` and `npm ci` with `added ... packages`.
- `--detach does not take a path argument 'estavel'` or `pathspec 'estavel' did not match`: the tag of the stable version is
  missing. Run `git fetch origin tag estavel` and repeat. If it goes on (`couldn't find remote ref`), the repository has no
  stable version yet: stop and tell the person. Don't go on from `main`: `--atualizar` only moves up to that tag.
- After the checkout there is no `ops/operacao/instalar.mjs`: that stable version is older than the installer. Stop and tell
  the person.

## 4. Install

```bash
node ops/operacao/instalar.mjs
```

- `--workspace <folder>`: where the data lives. Default: the last one used with this engine, otherwise `~/brain`.
- `--dono <name>`: the dashboard's user. Default: the last one, otherwise git's name.
- New workspaces are created in English. For Portuguese, set the `REVY_IDIOMA` variable to `pt` before the first run (`$env:REVY_IDIOMA="pt"` in PowerShell, `export REVY_IDIOMA=pt` in bash). Each
  person can also pick their language in the dashboard, under Settings.
- The folder must be empty, not exist yet, or already be this installation's workspace. With other things in it (a git
  repository, notes), the installer exits with `2` and "Nothing was changed"; the same goes for the
  engine, the home folder or a folder that contains one of them. Pick another folder with `--workspace`.
- In PowerShell `~` means nothing to node: `--workspace "$HOME\my-brain"`. In bash: `--workspace ~/my-brain`.

Run it in the background. Running it again is safe: it picks up where it stopped and neither erases nor regenerates anything.
The first time it stops at code `11`, the password: that's expected.

| Code | It means | What you do |
|---|---|---|
| `0` | Installed. The last line is `ready: dashboard at http://127.0.0.1:<port> (user <owner>)`. | Sections 6 and 7. |
| `1` | Error. The message says what happened and, almost always, what to do. | See below the table. |
| `2` | Wrong option (`usage: ...`), refused `--workspace` folder (`... Nothing was changed. Choose an empty folder ...`) or no terminal (`no terminal: ...`, on `senha` and `--desinstalar --apagar-dados`). | Check the command, pick another folder, or ask the person to run it in their terminal. |
| `10` | A prerequisite is missing: one `missing <item>: <how>` line for each. | Section 2. Install with the person's go-ahead and run again. |
| `11` | The dashboard password is missing. | **Stop.** Section 5. |
| `12` | OpenClaw refused the gateway's configuration. Up to 20 lines of the error come out, with secrets removed. | `falta o OpenClaw da instalação em ...` (this one is always in Portuguese: OpenClaw is missing): run the installer again. Anything else: run it once more; if it repeats, stop and give the person the lines. Don't edit the engine to get around it. |
| `13` | The services were registered, but something didn't answer in 4 minutes: `did not start: <gateway, painel, banco>; see <log>` (`painel` is the dashboard, `banco` the database). | See below the table. **Don't open the log**: it isn't masked. |
| `14` | Git has no name and email, which go into the workspace's commits. | Ask the person for both. With their go-ahead, run `git config --global user.name "<name>"` and `git config --global user.email <email>`. Run the installer again with the options the message repeats. |

**`warning:` lines are normal.** They show on every run and the installer goes on; so do you. Tell the person in one
sentence and continue.
- `warning: check that Docker opens at login; ...`: the person opens Docker Desktop, Settings, and turns on "Start Docker
  Desktop when you sign in". It always shows, even when that's on.
- `warning: without Claude Code (claude), Claude does not show up in the dashboard's chat`: everything else works without it.
- `model: none connected yet` and the sentence `Connect a model ...`: that's section 6, after the password.

**Code `13`.** Wait a minute (on Windows the scheduler retries every minute) and run the installer again. If `banco` (the
database) is on the list, check Docker. To see what is missing, these two, which don't print values:

```bash
node ops/operacao/servico.mjs estado --raiz "<workspace>"
node ops/operacao/diagnostico.mjs --raiz "<workspace>"
```

On a local installation `diagnostico.mjs` reads the workspace's `.env`, shows only names, never values, and doesn't ask for
anything a server would need (Telegram, backup, alerts, DeepSeek, Groq). With no model connected it prints
`aviso: modelo: Conecte um modelo...`: that's normal until section 6. `pendente` or `erro` on `OPENCLAW_GATEWAY_TOKEN`,
`BRAIN_DB_URL`, `openclaw-runtime` or `banco` is real: run the installer again. Don't ask the person for Telegram, DeepSeek or
Groq keys.

If that isn't enough, stop. Ask the person to open the log named in the message in their own terminal or editor, and not to
paste it in the chat: they tell you what they saw.

**Code `1`.** Read the message. Three cases need a decision from the person:
- `... belongs to another installation on this computer ...`, `... already exists and is not from this installation ...` or another refusal because a
  name is taken: the default names already belong to another installation or another OpenClaw. See "Use your own names". Don't
  erase or rename the other folder.
- `there is already a database revy-banco, from an earlier installation, and this workspace does not have its password` (from
  an earlier installation and this workspace doesn't have its password): stop. The person decides: either they put the old
  password in `.env` themselves, or erase the old data with the `docker` commands in the message. Erasing can't be undone.
- `this engine's OpenClaw is ... run node ops/operacao/instalar.mjs --atualizar`: the services run another version. Tell the
  person and, with their go-ahead, follow section 8.

Docker closed, network trouble or an antivirus holding the `runtime` folder: the message says so; fix it and run again. Any
other message: show it to the person and stop.

### Use your own names

The default names (`revy`, `revy-`, `revy-banco`) are fixed in the workspace template. Two installations on one computer with
the same names would share the profile folder, the services and the database. If the installer refuses because of that, or the
person already has something of theirs in `~/.openclaw-revy`:

1. Before installing, create `<workspace>/config/cliente.json` with this whole content.
2. Replace `ana` and `Ana` with a name of theirs: lowercase letters, numbers and hyphens, starting with a letter.
3. Run `node ops/operacao/instalar.mjs --workspace "<workspace>"`.

```json
{
  "nome": "Ana",
  "idioma": "en",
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

- A folder with only this file counts as empty.
- The profile lives in `~/.openclaw-ana`, the services are `ana-gateway` and so on, and the database is `ana-banco`.
- Once installed, a name only changes after `--desinstalar`. `projetoBanco` not even then.
- A second installation on the same computer needs another clone of the engine: one engine installs one workspace.

## 5. Stop: the dashboard password

At code `11`, stop. The person runs, in their terminal:

```bash
node ops/operacao/instalar.mjs senha
```

- It asks `New password for <owner> (at least 10 characters):` and `Again:`.
  Nothing shows on the screen.
- It worked: `password for <owner> saved; now run the installer again`.
- `the two don't match; nothing changed`, `the password needs at least 10 characters` or
  `cancelled` (code 130): they run it again.
- `no terminal: ...` (code 2): it was run through `!` or a pipe. Nothing was saved.

When they tell you, run the installer again (`node ops/operacao/instalar.mjs`). Now it registers the services, waits for the
gateway and ends with `ready: dashboard at ...` and a "Connect a model" line.

## 6. Connect a model

Without a model, the dashboard opens but the agent doesn't answer. The person runs one of these, in their terminal (there is
also `chave deepseek`, for a direct DeepSeek key):

```bash
node ops/agente/modelos.mjs chave opencode-go    # DeepSeek through OpenCode Go (a subscription at opencode.ai)
node ops/agente/modelos.mjs chave anthropic      # Claude through Anthropic's API key (console.anthropic.com)
```

- It asks for the key, which doesn't show on the screen.
- It worked: `key saved in .env (<VARIABLE>); default model: <model>; gateway and dashboard restarted`. The gateway takes up
  to 30 seconds to answer after that line: don't restart it again; check with code `13`'s commands (section 4).
- `the key has unexpected characters; check it and paste it again`: they copy it again, with no spaces
  or quotes.
- `the key is saved, but these didn't restart: <names>. Run: ...`: you run
  `node ops/operacao/servico.mjs reiniciar <names> --raiz "<workspace>"`.
- `no terminal: ...` (code 2) or `cancelled` (code 130): as in section 5.

## 7. Open the dashboard

The line `ready: dashboard at http://127.0.0.1:<port> (user <owner>)` has the address. The person opens it in the browser and
signs in with that user and their password. You don't sign in for them. To check later: code `13`'s two commands.

## 8. Update

Only when the person asks.

```bash
node ops/operacao/instalar.mjs --atualizar
```

It fetches the `estavel` tag, runs `git checkout --detach estavel` on the engine (never `git pull`), `npm ci`, the fixed
OpenClaw version and the database migration, and restarts the gateway and the dashboard. On Windows it stops the five services
during the switch (the agent is away for a few minutes) and turns them back on at the end, whether it worked or not. It exits
with 0 or 1.

| Message | What to do |
|---|---|
| `not updated: offline` | No internet, or git without the sign-in: the person runs `gh auth setup-git` in their terminal. Run again. |
| `not updated: sem-remoto` (no remote) or `not updated: pausado` (paused) | Stop and tell the person. |
| `not updated: espera-o-git-sync` | An engine file was edited. Run `git status` and show the person. Don't discard the change without them. |
| `... the update stopped: <reason>. ...` | Fix the reason and run `--atualizar` again. |
| `... Run: node ops/operacao/servico.mjs ...` | Run the command in the message with `--raiz "<workspace>"`. |
| `this installation was uninstalled ...` or `services: none registered, ...` | Run the installer (section 4). |

**If the terminal closed halfway** (window closed, process killed, computer off): run
`node ops/operacao/instalar.mjs --atualizar` again. It knows it stopped halfway, finishes the switch and turns the services
back on, even offline. Until then the services may be stopped. Don't erase `runtime`, `runtime.novo`, `runtime.velho` or
`estado/` inside the engine by hand.

## 9. Uninstall

Only when the person asks.

```bash
node ops/operacao/instalar.mjs --desinstalar
```

It removes the five services, erases `~/.openclaw-revy` and stops the database. That erases the gateway's sessions. The
workspace, the database volume and `<motor>/estado/instalacao.json` stay: the dashboard's chats are in Postgres and aren't
lost. To use it again, run the installer.

To erase the data too, the person runs, in their terminal:

```bash
node ops/operacao/instalar.mjs --desinstalar --apagar-dados
```

It lists what will go and only erases if they type `apagar`. With no terminal it exits with `2`; with Ctrl-C, `130`; either way
nothing was erased. The workspace, the database volume (every dashboard chat), `instalacao.json` and the profile go. The
engine's folder stays.

What it erases:
- Only what is proven to belong to this installation. What belongs to another, it refuses without touching anything. What
  can't be proven, it leaves in place and says where it is: show the person and don't erase it yourself.
- The workspace only if the folder was empty before the installation. Never the engine, the home folder, `~/.openclaw` or
  another profile.
- Stopped halfway: the message says what is gone and what to fix. Fix it and run the same command: it picks up from there.

## 10. Backup

One a day, on its own, the first time the computer is on after 2:30 am: database, conversations, workspace and keys, in an encrypted
file in `~/Revy-backups`. The last 7 are kept. Personal WhatsApp messages are left out. To keep them somewhere else (USB drive,
cloud folder), set `BACKUP_DESTINO=<a folder that already exists>` in the workspace's `.env`.

Tell the person two things: the backups are on the same disk, so they need to copy the `.gbb` files elsewhere now and then; and
they only open with the `BACKUP_CHAVE` in `.env`, which they should keep somewhere else. Don't read or show that key.

One right now (it replaces today's, if there is one): `node ops/operacao/servico.mjs rodar backup --raiz "<workspace>"`. The
result is in `<workspace>/.git/brain-servico-backup.log`.

To open a backup in an empty folder, the person puts the key in the `BACKUP_CHAVE` variable of their own terminal and runs
`node ops/operacao/backup.mjs restaurar <file.gbb> <empty folder>`. Out come the workspace, the OpenClaw profile and
`brain-banco.dump`. Don't copy them over a running installation: the top of `ops/operacao/backup.mjs` has the order.

## 11. Heads-up

Tell the person before you finish:

- **`terminal: true`** in `<workspace>/config/cliente.json` (a new workspace starts with `false`) gives the owner, through the
  agent, a shell on this machine without asking for a yes: the agent runs commands and reads any file the user can read. To turn
  it on, set `"terminal": true` in that file (Claude Code in the chat also depends on it) and run
  `node ops/operacao/servico.mjs reiniciar gateway painel --raiz "<workspace>"`.

## 12. No terminal: the Revy Agents app

Someone who only wants to open a server's dashboard (or, on Windows, run everything on the computer) doesn't need this file: the
app is at https://github.com/gacherubini/revy-releases/releases/latest. It isn't signed by Apple or Microsoft, so opening it
for the first time takes one step from the person:

- **Windows** (`Revy-<version>-instalador.exe`): "Windows protected your PC", "More info", "Run anyway".
- **Mac** (`Revy-<version>-arm64-mac.dmg` for Apple chips, `-x64-mac.dmg` for Intel): open the dmg and drag the Revy app to
  Applications. On macOS 14 or earlier, **right-click** the Revy app in Applications, **Open**, and **Open** again. On macOS 15 and
  later: open it once (it refuses), System Settings, Privacy & Security, **Open Anyway**. On the Mac the app only opens a
  server's dashboard; the "on this computer" mode is Windows only for now.

After that, updates arrive by themselves on both.
