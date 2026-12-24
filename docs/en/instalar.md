# Where to install Revy Agents

*[Em português](../instalar.md)*

| Where | Price | What you do | You need |
| --- | --- | --- | --- |
| [On your computer](#on-your-computer) | US$ 0 | download the app, or run one Docker command | 4 GB of free memory; it only works while the computer is on |
| [On a server, with one line](#on-a-server-with-one-line) | Hostinger KVM 2, 8 GB: US$ 8.99 a month paying 24 months upfront; renews at US$ 14.99 | paste one line in the server's terminal | Ubuntu 24.04, 4 GB of memory, 15 GB of free disk |
| [On a server, pasting a text](#on-a-server-pasting-a-text) | DigitalOcean, 4 GB: US$ 24 a month | paste a text while creating the server | the same |

Prices seen on December 24, 2026, on the [Hostinger](https://www.hostinger.com/pricing/vps-hosting) and
[DigitalOcean](https://www.digitalocean.com/pricing/droplets) pages. Both are examples: any new server with Ubuntu 24.04 will do. If
the Developer will run tests, prefer 8 GB. The model your agents use is paid separately, in all three cases.

## On your computer

Whoever uses the computer is already in. The first time, the dashboard offers to create an account, with Google or with an email and a
password; **Not now** carries on without one.

- **With the app**, on Windows and Mac: download it from https://github.com/gacherubini/revy-releases/releases/latest. On a Mac the app
  only opens a Revy Agents that runs on a server; to run it on the Mac itself, use Docker.
- **With Docker**: `docker compose up -d` and the address shown in the log. The guide is [docker.md](docker.md).

## On a server, with one line

Use a new server, just for this. When creating it, choose **Ubuntu 24.04**. Then open its terminal (the provider has one in the
browser) and paste:

```sh
curl -fsSL https://raw.githubusercontent.com/gacherubini/revy-agents/main/ops/instalar-vps.sh | sudo bash
```

About 10 minutes later it shows the address where you create your account.

## On a server, pasting a text

No terminal needed to install. On DigitalOcean, in **Create Droplet**, choose Ubuntu 24.04 and 4 GB. Under **Additional Options**, turn on
**Startup scripts** and paste:

```sh
#!/bin/bash
curl -fsSL https://raw.githubusercontent.com/gacherubini/revy-agents/main/ops/instalar-vps.sh | bash
```

About 10 minutes after the server starts, click **Console** on its page: the address where you create your account is on the first
screen. On other providers the field is usually called *user data* or *cloud-init*.

## Your account

The address already carries the installation code. Click **Continue with Google**, or choose a username and a password, and you're done: the code dies, and nobody else can
create an account there. It lasts 24 hours. If it expired, run the same line again in the server's terminal: it doesn't change
anything that already exists, and it shows another code.

If you created the account with a password, you can turn on Google later, in **My profile** ([how](docker.md#sign-in-with-google-optional)).

## Your own address

Without a domain, the address is the server's IP ending in `.sslip.io`, a free service run by someone else. For everyday use, prefer
your own: create an `A` record pointing to the server's IP, with no `AAAA`, and add `-s -- --dominio panel.example.com` after `bash`. You can do it
later; running it again only changes the address. For the Developer's **Open the app** button to work there, also create the `A` record
`app.panel.example.com` ([docker.md](docker.md#open-the-apps-the-developer-builds)); `.sslip.io` needs nothing.

## What the installer does

The file is [`ops/instalar-vps.sh`](../../ops/instalar-vps.sh). It installs Docker from the official repository, opens only ports 80, 443 and
the SSH one (22) in the firewall, turns on Ubuntu's security updates and starts Revy Agents in `/opt/revy`, with HTTPS. It doesn't
ask for passwords or keys.

On a server, whoever gets into your account has a terminal and the accounts you connected: use a long password that you use nowhere else.

## Afterwards

```sh
cd /opt/revy
sudo ops/docker/atualizar.sh                             # update, with a backup first
sudo docker compose exec revy revy chave                 # the key that opens the backups: keep it off the server
sudo docker compose exec revy revy senha                 # forgot the password
```

The daily backup stays on the server itself. Copy it somewhere else: [docker.md](docker.md#backup).
