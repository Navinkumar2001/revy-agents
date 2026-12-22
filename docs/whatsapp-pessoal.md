# WhatsApp pessoal: o que fica guardado

*[In English](en/whatsapp-pessoal.md)*

A conexão "WhatsApp" da tela Conexões liga o WhatsApp do próprio dono, pela conexão de aparelho (Baileys, não oficial).
Não é o canal WhatsApp da Revy nem a prospecção. Por ora só o dono da instalação conecta, e só ele lê.

| O quê | Onde | Por quanto tempo |
|---|---|---|
| Sessão do aparelho (as chaves que mantêm o celular conectado) | `~/<pastaDados>/whatsapp-pessoal/<workspace>/sessoes/<pessoa>/`, pasta 0700 e arquivos 0600, fora do workspace e do backup | até desconectar |
| Token e porta do serviço local | `~/<pastaDados>/whatsapp-pessoal/<workspace>/servico.json`, 0600 | enquanto o serviço roda |
| Situação da conexão (final do número, ligada ou não) | `estado/whatsapp-pessoal.json` no workspace, sem segredo | até desconectar |
| Mensagens: texto, quem mandou, conversa, hora; de mídia só o tipo e a legenda (nada é baixado) | banco do brain, tabelas `whatsapp_pessoal_*`, por pessoa | 90 dias; o timer apaga o resto a cada 15 min |
| Conversas (nome; se é temporária) | as mesmas tabelas | enquanto houver mensagem dos 90 dias |
| Contatos (nome, número) | as mesmas tabelas | enquanto a conta estiver conectada ou houver mensagem |
| Hora de cada leitura do agente (sem o que leu) | `whatsapp_pessoal_leituras` | 90 dias |
| Envios (destinatário, hora, id do sim; sem o texto) | `whatsapp_pessoal_envios` | 2 dias (o limite por hora conta por eles) |

O cartão do sim de cada envio (destinatário e texto inteiro) fica na tabela `aprovacoes`, como todo cartão, e esse vai no
backup.

`<pastaDados>` vem de `config/cliente.json` (padrão `.local/share/brain`); `<workspace>` é um código da pasta do workspace.

Não é guardado: status, canais, mensagens temporárias, mensagens de visualização única, reações. Mensagem apagada por quem
mandou é apagada aqui também.

O backup noturno leva a estrutura das tabelas, sem as linhas (`--exclude-table-data=whatsapp_pessoal_*`), e não leva a
pasta da sessão. Restaurar um backup não traz as conversas: elas voltam só com o histórico que o celular manda ao conectar.

## Como apagar

- **Desconectar** (Conexões, cartão WhatsApp): tira o aparelho no celular, apaga a sessão e desmarca o WhatsApp de todos os
  agentes. As mensagens ficam até o passo seguinte.
- **Apagar mensagens guardadas**: o mesmo cartão pergunta à parte, logo depois de desconectar (ou a qualquer hora, com a
  conta desconectada). Apaga mensagens, conversas e contatos da pessoa.
- **Desinstalar com `--apagar-dados`**: leva também a pasta da sessão.
- Esconder a conexão: `"modulos": { "whatsappPessoal": false }` em `config/cliente.json`.

## Instalação nova

O serviço `<prefixo>whatsapp-pessoal` é registrado parado e sem agenda. O cartão aparece para o dono; ao conectar, o painel
grava `modulos.whatsappPessoal: true` no `config/cliente.json` (commit normal) e sobe o serviço. Sem ninguém conectado, o
serviço sai sozinho e o timer não o liga.
