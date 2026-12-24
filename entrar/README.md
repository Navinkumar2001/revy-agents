# entrar

O endereço por onde passa o **Continuar com Google** de todas as instalações do Revy Agents: um Cloudflare Worker chamado
`revy-entrar`, em `https://entrar.revyapp.com.br`.

O Google só devolve a pessoa para um endereço cadastrado antes, e cada painel mora num lugar (`localhost`, um domínio, um túnel).
Este endereço é o único cadastrado. Ele recebe a pessoa do Google e a entrega ao painel que pediu, e assim ninguém precisa criar nada
no Google Cloud.

Ele não tem segredo, não guarda nada e não escreve registro. O email da pessoa passa por ele dentro do token do Google, que segue para
o painel. A única coisa que fica é um cookie no navegador dela, com um resumo dos painéis que ela já confirmou.

## O caminho

1. O painel sorteia `estado` e `desafio`, guarda os dois num cookie assinado e manda o navegador para
   `/google?volta=<painel>/entrar/google/retorno&estado=…&desafio=…&idioma=pt`.
2. O Worker confere o endereço de volta: `https`, ou `http` só em `localhost`, `127.0.0.1` e `[::1]`, com esse caminho exato. Se o painel
   está na internet e este navegador ainda não o viu, mostra **Entrar em painel.exemplo.com** e espera um clique. Depois manda ao
   Google, com `nonce = sha256(volta + "\n" + desafio)`.
3. O Google devolve o token por POST em `/google/retorno`. O Worker confere tudo de novo, inclusive se este navegador já confirmou o
   painel, e só entrega se o `nonce` do token é o daquele
   painel. A entrega vai depois do `#`, que não chega a registro nem a `Referer`.
4. O painel confere a assinatura do Google, para quem o token foi feito, a hora, o `nonce` e o cookie
   (`site/servidor/id-token.mjs`, `site/servidor/google-login.mjs`). O Worker não consegue assinar um token.

Ainda assim, quem tomar este endereço fica no meio do caminho: pode trocar o pedido de uma pessoa que está entrando pelo dele, e abrir o
painel dela. A conta da Cloudflare, o DNS do domínio e o cliente no Google guardam a porta de todas as instalações que usam o endereço:
ligue a verificação em duas etapas nos três.

`/` e `/privacidade` levam ao site e à política de privacidade: são os links que o Google pede para mostrar na tela dele.

## Arquivos

| Arquivo | O que é |
|---|---|
| `entrar.mjs` | as regras: o que entra, para onde vai, o que não é entregue |
| `paginas.mjs` | as três páginas, em português e inglês, sem script |
| `worker.mjs` | a porta do Worker |
| `montar.mjs` | copia da tela de entrar do painel o CSS, as fontes e o desenho para `publico/` |
| `local.mjs` | o mesmo Worker neste computador, para testar |

`node --test entrar/entrar.test.mjs` roda sem dependência nenhuma.

## Rodar o seu

1. No [Google Cloud](https://console.cloud.google.com/auth/clients), crie um cliente do tipo **Aplicativo da Web** e cadastre só um URI
   de redirecionamento: `https://<seu endereço>/google/retorno`. As permissões são `openid` e `email`. O segredo que o Google mostra não é
   usado em lugar nenhum. Publique o app ("Em produção"); em teste, só entram os usuários da lista.
2. Ponha o número do cliente em `vars.CLIENTE`, no `wrangler.jsonc`.
3. Nesta pasta, `npx wrangler deploy`. Depois ligue o seu domínio ao Worker (na Cloudflare: Workers, `revy-entrar`, Settings, Domains &
   Routes, Custom domain). O endereço `workers.dev` fica desligado de propósito.
4. Em cada painel, no `.env`: `REVY_GOOGLE_ENTRADA=https://<seu endereço>` e `REVY_GOOGLE_CLIENTE=<o número do cliente>`.

Quem não quer o Google no painel põe `REVY_GOOGLE_CLIENTE=desligado`.

No nosso, os dois valores estão em `site/servidor/google-login.mjs` (`ENTRADA_PADRAO` e `CLIENTE_PADRAO`). Com `CLIENTE_PADRAO` vazio, o botão do
Google não aparece em lugar nenhum. Um teste confere que o cliente é o mesmo aqui e lá.
