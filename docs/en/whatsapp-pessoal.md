# Personal WhatsApp: what is stored

*[Em português](../whatsapp-pessoal.md)*

The "WhatsApp" connection in Connections links the owner's own WhatsApp as a linked device (Baileys, unofficial). It is not
Revy's WhatsApp channel. For now only the installation's owner can connect it, and only they can read it.

| What | Where | For how long |
|---|---|---|
| Device session (the keys that keep the phone linked) | `~/<pastaDados>/whatsapp-pessoal/<workspace>/sessoes/<person>/`, folder 0700 and files 0600, outside the workspace and the backup | until you disconnect |
| Token and port of the local service | `~/<pastaDados>/whatsapp-pessoal/<workspace>/servico.json`, 0600 | while the service runs |
| Connection status (last digits of the number, on or off) | `estado/whatsapp-pessoal.json` in the workspace, no secrets | until you disconnect |
| Messages: text, sender, chat, time; for media only the type and caption (nothing is downloaded) | the database, `whatsapp_pessoal_*` tables, per person | 90 days; the timer deletes the rest every 15 min |
| Chats (name; whether temporary) | the same tables | while there are messages from the last 90 days |
| Contacts (name, number) | the same tables | while the account is connected or has messages |
| Time of each read by the agent (not what it read) | `whatsapp_pessoal_leituras` | 90 days |
| Messages sent (recipient, time, id of the yes; not the text) | `whatsapp_pessoal_envios` | 2 days (the hourly limit counts them) |

The approval card for each message sent (recipient and full text) is stored in the `aprovacoes` table, like every card, and
that one does go in the backup.

`<pastaDados>` comes from `config/cliente.json` (default `.local/share/brain`); `<workspace>` is a code for the workspace
folder.

Not stored: statuses, channels, disappearing messages, view-once messages, reactions. A message deleted by its sender is
deleted here too.

The nightly backup has the structure of the tables without the rows (`--exclude-table-data=whatsapp_pessoal_*`), and leaves out
the session folder. Restoring a backup doesn't bring the chats back: they only return with the history the phone sends when it
connects.

## How to delete it

- **Disconnect** (Connections, WhatsApp card): removes the device on the phone, deletes the session and unticks WhatsApp in
  every agent. The messages stay until the next step.
- **Delete stored messages**: the same card asks separately, right after disconnecting (or at any time while the account is
  disconnected). It deletes the person's messages, chats and contacts.
- **Uninstall with `--apagar-dados`**: also takes the session folder.
- Hide the connection: `"modulos": { "whatsappPessoal": false }` in `config/cliente.json`.

## New installation

The `<prefix>whatsapp-pessoal` service is registered stopped and with no schedule. The card shows for the owner; on connecting,
the dashboard writes `modulos.whatsappPessoal: true` to `config/cliente.json` (a normal commit) and starts the service. With
nobody connected, the service exits by itself and the timer doesn't start it.
