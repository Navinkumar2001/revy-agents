# Privacy policy

Last updated: December 24, 2026. [Em português](PRIVACY.pt.md).

Revy Agents is free software that runs on your computer or your server. There is no account with us, no telemetry, no
analytics and no ads. We can't see your conversations, files or keys. The only address of ours it uses is the one that completes
"Continue with Google", described below, and only if you choose to sign in that way.

## What stays with you

Conversations, memory, files, routines, tasks, the database, the backups and the keys in `.env` stay on the machine where you
installed Revy Agents. If you choose to back up the workspace to a Git repository, it goes to the repository you picked.

## What leaves your machine, and when

Agents need outside services to work. This program sends information to the services below only when you connect them or when
the feature that needs them is used:

| Service | What is sent | When |
| --- | --- | --- |
| Your AI model provider (Anthropic, DeepSeek or another through OpenCode) | Your message, the conversation, and the memory, files and tool results the agent needs to answer | Every time an agent works |
| Apps you connect (such as Gmail, Calendar, Drive, GitHub, Telegram, WhatsApp, or an MCP server) | What the agent reads, sends or changes in that app | When you connect the app and an agent uses it |
| Composio, if you use it to connect apps | The requests to those apps and their answers | When an agent uses an app connected through it |
| Web search (Parallel by default, or Brave with your key) and the pages it opens | The search terms, and the address of the page | When an agent searches or opens a page |
| Groq, with your key | The audio you record or receive | When audio is turned into text |
| Google Gemini, with your key | The audio and text of the call | When you use voice conversation |
| Google and `entrar.revyapp.com.br`, our address | Your Google account's email and ID, and the address of your dashboard | When you use "Continue with Google" |
| Your browser's push service | The notification, encrypted | When you turn notifications on |
| GitHub | Your IP address and the app's version | The desktop app looks for updates 30 seconds after it opens and every 4 hours; installing and updating also download files |

Google only returns people to an address registered in advance, so "Continue with Google" passes through `entrar.revyapp.com.br`, which
hands the answer to your dashboard. That address stores nothing and keeps no logs. It leaves one cookie in your browser, with a
summary of the dashboards you already confirmed. It runs on Cloudflare. You can sign in with a password instead, or
[run your own address](entrar/README.md).

Some optional parts reach other public services only when you use them: the sales agent looks for photos on Unsplash and Pexels,
and the connections screen searches the public MCP registry and loads logos of apps. Installing also downloads packages from npm
and, on Docker, images from their registries.

Revy Agents runs other programs, mainly Claude Code (Anthropic) and OpenClaw. They follow the settings and policies of who makes them,
including any usage data they collect themselves.

Each service has its own privacy policy, and you choose which ones to use. Before you connect a model or an app, read what it
does with the data. For AI models, check in your account whether your conversations may be used for training.

## Other people's data

You decide what the agents read, so you are responsible for the data of clients, colleagues and contacts that you put in Revy Agents.
In a company, tell people that you use AI agents and follow the law that applies to you, such as LGPD or GDPR.

## Seeing and deleting your data

Everything is on your machine, so you can read, copy or delete it at any time. To erase it all:

- **Docker:** `docker compose down -v` in Revy's folder.
- **Installed on the computer:** `node ops/operacao/instalar.mjs --desinstalar --apagar-dados`.
- **Desktop app:** uninstall it in the system's settings, then delete the workspace folder you chose and the app's data folder
  (`%APPDATA%\Revy` on Windows, `~/Library/Application Support/Revy` on Mac).

What you already sent to an outside service has to be deleted there.

## The website

The [website](https://revy-agents.g-cherubini.workers.dev) sets no cookies and has no analytics. It is hosted by Cloudflare, and
the downloads by GitHub; both process your IP address to deliver the page or the file.

## Changes and questions

Changes to this page are in its [history](https://github.com/gacherubini/revy-agents/commits/main/PRIVACY.md). Ask in
[Discussions](https://github.com/gacherubini/revy-agents/discussions). For something private or a vulnerability, follow
[SECURITY.md](SECURITY.md).
