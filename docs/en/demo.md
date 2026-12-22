# Demo with made-up data

*[Em português](../demo.md)*

A complete installation for Duarte Accounting, an accounting firm that doesn't exist, with 84 clients: Marina (the owner)
and five other people, seven agents, eight projects, five skills, nine routines, 35 chats, memory, the day's spending and six
proposals waiting for a "yes". Use it to record videos and show the product without opening anyone's data. An
installation in Portuguese gets the same story set in a Brazilian firm.

## Start

The short way is Docker: [`docker.md`](docker.md), section "See it with made-up data". Without it:

On your computer, not on the VPS. One copy of the engine installs a single workspace: use a fresh copy, with the prerequisites
in section 2 of [install.md](install.md). If this computer already has another installation, the demo needs its own names; the installer
refuses and says what to change.

```sh
npm ci
node ops/operacao/instalar.mjs --workspace "$HOME/revy-demo" --dono marina   # stops at the code that asks for the password
node ops/operacao/instalar.mjs senha                                         # the dashboard password, in your terminal
node ops/operacao/demo.mjs --workspace "$HOME/revy-demo"                     # the story
node ops/operacao/instalar.mjs                                               # starts the services and prints the address
```

Sign in to the dashboard as `marina`. For the chat to answer, connect a model in Settings.

## What is real and what isn't

- The chats, the memory and the spending are made up. What you ask in the chat is answered by the model you connected, and
  costs real money.
- The day's spending only shows on the day the demo is created: record the video that day.
- The routines also run on schedule, with that model. To avoid the cost, turn them off in Routines.
- No account comes connected. The "yes" card for an email only appears with a Gmail connected in Connections: use an account
  made for the demo and send to an address of yours, because the `@example.com` addresses in the story belong to nobody.

## Change the story

The text is in `modelos/demo-en/` (`modelos/demo/` for Portuguese): `demo.json`, `skills/` and `arquivos/`. Dates are relative (`diasAtras`, with the São Paulo
`hora` in chats, `emDias` in deadlines), so the demo never looks old on the day it is created.

## Start over

The command refuses to run twice on the same workspace. To redo it, delete this installation and repeat the steps:

```sh
node ops/operacao/instalar.mjs --desinstalar --apagar-dados   # deletes the demo's workspace and database
```
