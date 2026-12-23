# Security

Please don't open a public issue for a vulnerability.

Use **Security › Report a vulnerability** in this repository on GitHub. Only the maintainers see it. Tell us the version (the
commit), what someone could do with it, and the steps to reproduce it. Leave out real keys and other people's data.

We fix the latest version on `main`. There are no older supported versions.

## What counts

These matter most to us:

- an action with an outside effect that runs without the owner's "yes", on an agent that doesn't act on its own;
- anyone but the owner turning on "Acts on its own", or text from outside doing it;
- a team member reaching someone else's private area, or an account marked "Only mine";
- a web page, email or audio message that gets approved as if it were the owner;
- a secret from `.env` showing up in a chat, a log or a file the agent can read.

## "Acts on its own" is the owner's choice

It is off for every agent until the owner turns it on, with their password. From then on that agent sends, creates and changes
things in the connected apps without asking, so it isn't a bypass by itself. It still asks before spending money, deleting for
good, and touching passwords or access. Those three are recognized by the tool and by the words in the request: in the browser,
Revy sees the text of the button, not what the page does with the click. A case that slips through is worth reporting.

## The shell on Docker is by design

On Docker, `terminal` starts on. The owner's Revy, Claude in the owner's chats and the Developer run commands inside the
container without asking for a "yes". The "yes" is a gate on tools with outside effects, not on shell commands, so a command
that sends data out or pushes to a repository isn't a bypass by itself. A prompt injection that gets this far can read
everything in the container: the workspace and its `.env`, the Claude, GitHub and browser sessions, the backups and the
database. It can also use the network, including services on the host.

These are still vulnerabilities:

- a team member getting a shell or a browser;
- a command escaping the container, or reaching a folder of the host;
- any of this working after `revy terminal desligar` and a restart.

Outside Docker the shell starts off (`terminal: false` in `config/cliente.json`). How to turn it off on Docker, and what
stops working: [docs/en/docker.md](docs/en/docker.md#what-the-agents-can-reach).
