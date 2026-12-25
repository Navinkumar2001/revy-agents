# Revy Agents on Docker

*[Em português](../docker.md)*

The dashboard, the agents, the routines, the database and the backup, with one command. You need Docker with Compose 2
(Docker Desktop on Windows and Mac), 4 GB of memory and 8 GB of disk.

## Start

In the engine's folder:

```sh
docker compose up -d           # the first time builds the image: about 5 minutes
docker compose logs -f revy    # the address that opens the dashboard
```

Open the address in the line `to sign in, open:` and connect a model in **Setup**. Your Claude account is enough for the chat and the
Developer; Telegram and routines need an OpenCode Go key, which also runs the chat. The Claude program is downloaded in the
background on the first start, and the dashboard works meanwhile. If the connection drops halfway, it tries again by itself.

That address opens the dashboard once, up to 15 minutes after the start. The first screen asks how you want to sign in: **Continue
with Google**, **Create account** with an email and a password, or **Not now**, which carries on without an account on this computer.
To sign in again, in another browser or later, this command gives you a new address, good for 60 seconds:

```sh
docker compose exec -u root revy revy entrar
```

`-u root` is the proof that it's you: only whoever controls Docker can enter the container as root, and the agents run as
another user. If you chose "Not now", create a password or turn on Google whenever you like, in **My profile**. The dashboard also asks
for a password when you turn on "Acts on its own", and it doesn't open on an internet address until it has an owner.

To choose things beforehand, put them in a `.env` file next to `compose.yml`:

| Variable | What it is | Without it |
| --- | --- | --- |
| `REVY_DONO` | your name; becomes the dashboard username | `owner`, or `dono` with `REVY_IDIOMA=pt` |
| `REVY_IDIOMA` | language of the dashboard and the agents: `en` or `pt` | `en` |
| `REVY_EMAIL` | signs the workspace history | `<username>@revy.local` |
| `REVY_SENHA` | dashboard password, 10 characters or more | none: you sign in with the address above |
| `REVY_PORTA` | port on your computer | `8787` |
| `REVY_PORTA_APPS` | port of the apps the Developer builds | `8788` |
| `REVY_NAVEGADOR` | `0` turns off Revy's browser, for machines short on memory | on |
| `TZ` | time zone of the container; routines use the one in Settings | `America/Sao_Paulo` |

The first four only count on the first start. After that, each person changes the language in **Settings**.

## Revy's browser

Revy has its own browser. You can see and use it in the dashboard, under your name, in **Screen**. Sign in there to the sites
Revy should work on: the sessions are kept and shared by all agents. There is only one browser, so if you use the Screen
while an agent is browsing, you share the page with it.

Whoever signs in to the dashboard as the owner can use those sessions. Prefer accounts you would lend to an assistant.

Agents cannot open the dashboard in the browser, so none of them can approve its own actions.

## The Developer agent

In **Setup › GitHub**, click **Sign in to GitHub** and paste the code on the page that opens. With Claude connected too,
the Developer downloads a repository, works on a separate copy and opens the PR from your account.

Its code runs inside the container, with the reach described right below. The image has Node 24, Python 3 and git. It can read and edit a project in another language, but it can only
test it if you add that language to the image.

### Open the apps the Developer builds

When a task reaches main, the green card in the chat gets an **Open the app** button. Revy Agents starts the app and opens it in a
tab, with the sample login when there is one. One app is open at a time, and it closes by itself after 30 minutes without use. What
you save in it is still there next time.

The app opens at an address separate from the dashboard, and the dashboard doesn't pass your login to it:

| Where Revy Agents runs | What to do |
| --- | --- |
| On this computer | nothing: it opens on port 8788. If another program already uses it, put `REVY_PORTA_APPS=8790` in `.env` and run `docker compose up -d` |
| On a server with an `.sslip.io` address | nothing: it opens at `app.<address>` |
| On a server with your own domain and Revy Agents' own certificate | create an `A` record from `app.panel.example.com` to the same IP and run `docker compose restart revy` |
| Behind Cloudflare Tunnel | the three steps below |
| On a server you open over SSH | carry port 8788 through the tunnel too: `ssh -L 8787:127.0.0.1:8787 -L 8788:127.0.0.1:8788 user@your-vps` |

With Cloudflare Tunnel:

1. In the dashboard's own tunnel, create another public address, such as `panel-app.example.com`, pointing to `http://localhost:8788`.
   Keep the name one level deep: Cloudflare's free certificate doesn't cover `app.panel.example.com`.
2. If the dashboard has an Access application, add that name to the same application.
3. In `.env`, `REVY_DOMINIO_APPS=panel-app.example.com`, then `docker compose up -d`. On an installation without Docker the line is
   `PAINEL_APPS_DOMINIO=panel-app.example.com`, in the workspace's `.env`, and the service to restart is the dashboard.

Only whoever opened the app from the dashboard gets in: the address alone shows a notice. People with an account who aren't the owner
don't see the button. The app runs with the Developer's own reach, described just below.

On this computer, the separate address protects you from accidents, not from an app built to steal. The browser sends the cookies of
`localhost` to every port on it, and such an app can take the tab to its own port and receive the dashboard login. Don't open an app
you don't trust here. On a server where the apps have their own address, the app's page can't reach the login.

A tab left open from an earlier app can read the app you open next. Close it first if one shouldn't see the other.

## What the agents can reach

On Docker the agents' shell starts **on**. Whoever has it runs commands inside the container **without asking for your
"yes"**. The "yes" covers the tools of your connected apps (sending an email, creating an event); a command that does the same
thing another way doesn't go through it.

An agent with a shell reaches everything the server reaches. So "Acts on its own", the "yes" and the dashboard sign-in are no
barrier against it: they prevent mistakes, they don't hold back something that runs commands. It can't ask for a sign-in
address, but it can change the dashboard's files, which belong to the same user. If that worries you, turn the shell off (below).

| Who | Shell |
| --- | --- |
| Your Revy | yes, in every chat, Telegram included |
| Claude, in the chat of any of your agents | yes. It also edits files and commits; Revy sends the result to the main branch of your private repositories, or opens a draft PR when it can't |
| The Developer | yes, in every stage of a card |
| Other agents you create, without Claude | no |
| Team members | never, and no browser either |

A command can reach:

- Revy's folder (`/home/revy`): memory, chats, the `.env` with your keys, and the Claude, GitHub and browser sessions;
- the backups (`/backups`), the database password and the database itself;
- the internet and, over the network, other services on your computer and at home. On Docker Desktop that includes the ones
  that only listen on `127.0.0.1`.

It can't reach your computer's folders or control Docker: neither is mounted in the container, which doesn't run as root.

To turn it off:

```sh
docker compose exec revy revy terminal desligar    # ligar turns it back on
docker compose restart revy
```

Without the shell, your Revy keeps its tools, browser and Telegram, but only reads and writes files in its own area; Claude
leaves the chat and the Developer doesn't run. You then need the OpenCode Go key to chat.

## See it with made-up data

```sh
REVY_DEMO=1 REVY_PORTA=8797 REVY_PORTA_APPS=8798 docker compose -p revy-demo up -d
docker compose -p revy-demo logs -f revy
```

In PowerShell, on Windows:

```powershell
$env:REVY_DEMO="1"; $env:REVY_PORTA="8797"; $env:REVY_PORTA_APPS="8798"; docker compose -p revy-demo up -d
Remove-Item Env:REVY_DEMO, Env:REVY_PORTA, Env:REVY_PORTA_APPS    # otherwise your own Revy would start as a demo in this terminal
docker compose -p revy-demo logs -f revy
```

This is a separate installation, at http://localhost:8797, with the story in [`demo.md`](demo.md). To delete only it:
`docker compose -p revy-demo down -v`.

## On a VPS

On a new server, one line installs everything, with HTTPS and the screen where you create your account:
[instalar.md](instalar.md). The rest of this section is for doing it by hand.

The dashboard only answers its own machine. From yours, open a tunnel and use http://localhost:8787:

```sh
ssh -L 8787:127.0.0.1:8787 user@your-vps
```

Don't replace `127.0.0.1` in `compose.yml` to open the port to the internet: without HTTPS, the password travels in the clear.

## Your own address, with HTTPS

This lets you open it from your phone without the SSH tunnel. Whoever signs in as the owner has a terminal inside the
container and the accounts you connected, so think about who guards the door.

### Through Cloudflare Tunnel (recommended)

No port is open on your machine, it also works on a computer at home, and Cloudflare Access asks for a sign-in before anyone
reaches the password screen. You need a domain on Cloudflare.

1. In Cloudflare's Zero Trust dashboard, create an Access application for `panel.example.com` that only accepts your email.
   Do this before the tunnel, so the address is protected from the start.
2. Create a tunnel, copy its token and point the public address `panel.example.com` to `http://localhost:8787`.
3. In the `.env` next to `compose.yml`, then `docker compose up -d`:

```sh
REVY_DOMINIO=panel.example.com
TUNNEL_TOKEN=<the token>
```

One token, one installation: with the same token in two places, Cloudflare splits the visits between them. If this terminal
already has a `TUNNEL_TOKEN` in its environment, that one wins over the one in `.env`.

### Directly on the VPS

Revy gets and renews the certificate by itself. **The dashboard password is the only lock between the internet and everything
in it**: use a long one that you use nowhere else. Too many wrong passwords block whoever
tried them, and the browser you already signed in with keeps getting in.

1. On your domain, create an `A` record from `panel.example.com` to the VPS's IP, without the `AAAA`: over IPv6 Docker usually
   hides the visitor's address, and one block would then apply to everybody.
2. Open ports 80 and 443 in your provider's firewall.
3. In the `.env`, then `docker compose up -d`:

```sh
REVY_DOMINIO=panel.example.com
COMPOSE_FILE=compose.yml:compose.dominio.yml
```

An installation that still has no password shows only the **Create account** screen at that address, and it asks for the
installation code. The code is in `docker compose logs revy`, lasts 24 hours and dies when the account is created. For another
one: `docker compose exec -u root revy revy entrar --codigo`.

If it doesn't open within two minutes, the reason is in the log:
`docker compose exec revy revy registro dominio` (for the tunnel, `tunel`).

Either way, http://localhost:8787 still works on the machine itself. To remove the address, delete those lines from `.env` and
run `docker compose up -d`.

### Sign in with Google (optional)

Click **Continue with Google** when you create the account, or turn it on later in **My profile, Google**. There is nothing to set up.
The account you connected is the only one that opens the dashboard. If you also have a password, both ways work.

Google only sends people back to a registered address, so the trip goes through `entrar.revyapp.com.br`, an address of ours that hands
the result to your dashboard and stores nothing ([the code](../../entrar/README.md)). The first time you use it with a dashboard on
its own domain, it shows the address you are going to. Your dashboard is what checks that the sign-in is real, by Google's signature.
To use your own address, fill in `REVY_GOOGLE_ENTRADA` and `REVY_GOOGLE_CLIENTE` in `.env`.

## Day to day

```sh
docker compose stop             # stops; your data stays
docker compose up -d            # starts
ops/docker/atualizar.sh         # updates (below)
docker compose exec revy revy registro gateway   # a service's last lines: gateway, painel (dashboard), timer, backup
```

`docker compose down` doesn't delete anything either. **`docker compose down -v` deletes everything**, backups included.

## Update

On Linux and Mac, in the engine's folder:

```sh
ops/docker/atualizar.sh
```

It gets the code, builds the new image, saves a backup, swaps the containers and waits for Revy to answer. If something fails
before the swap, the previous version keeps running. If the new version doesn't come up, it tells you where to look; the
backup from before is in the `backups` volume, and the next run installs the fix as soon as there is one. The swap interrupts
whatever the agents are doing.

To update by itself every night, run `crontab -e` and add this line with the right folder. With no new version, nothing
restarts; if Revy is stopped, it leaves it alone.

```
30 4 * * * /home/you/revy/ops/docker/atualizar.sh >> "$HOME/revy-atualizar.log" 2>&1
```

On Windows, do it by hand: `docker compose exec revy revy backup`, then `git pull` and `docker compose up -d --build`.

Building an image for each version takes disk space. Now and then, `docker builder prune` deletes the build leftovers,
including those of your other projects.

## Backup

One a day, encrypted, in the `backups` volume: workspace, database, chats and sessions. If today already has one, the backup
you ask for, or the one an update makes, goes to an `extra-<date and time>` folder without replacing the first; the last 5
stay. The backup lives on the same computer, so copy
it somewhere else, together with the key. Without the key, the backup can't be opened.

```sh
docker compose exec revy revy chave          # keep it in a password manager
docker compose exec revy revy backup         # one now, without waiting for today's
docker compose cp revy:/backups/. ./backups  # copies them to this folder
```

## Restore, or move to another computer

On the new computer, with the engine's folder and the file in `./backups`:

```sh
docker compose stop revy        # if it is already running here
chmod a+r backups/*.gbb         # Linux only: Revy reads the file as another user
docker compose run --rm -v "$PWD/backups:/entrada:ro" revy restaurar /entrada/<file>.tgz.gbb
docker compose up -d
```

On Windows, use PowerShell and skip the `chmod` line. In Git Bash, run `export MSYS_NO_PATHCONV=1` first: otherwise it turns
`/entrada` into a Windows folder, and Revy answers that it couldn't find the file.

It asks for the key. The dashboard username and password go back to the ones in the backup. If there is already an
installation here, the command refuses; with `--substituir` at the end, it backs up what was there and puts the other in its
place. The first start after that takes a few extra minutes.

## The ready-made image

There is no ready-made image to download: it contains Chrome, which
[can't be redistributed](../../THIRD_PARTY_NOTICES.md#docker-image). That is why `docker compose up` builds the image on your
computer, on a regular PC or on ARM (Apple silicon Macs, ARM VPSs).

If you have several machines, you can build it once and keep it in a private registry of yours. This line in `.env` makes Compose and
`atualizar.sh` download it from there instead of building:

```sh
REVY_IMAGEM=<your registry>/revy:latest
```

With it, updating on Windows is `git pull`, `docker compose pull` and `docker compose up -d`.
