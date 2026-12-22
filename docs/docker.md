# A Revy no Docker

O painel, os agentes, as rotinas, o banco e o backup, com um comando. Precisa do Docker com o Compose 2 (no Windows e no
Mac, o Docker Desktop), 4 GB de memória e 6 GB de disco.

## Subir

Na pasta do motor:

```sh
docker compose up -d           # a primeira vez monta a imagem: uns 5 minutos
docker compose logs -f revy    # endereço, usuário e a senha inicial, que aparece só uma vez
```

Abra http://localhost:8787, entre e conecte um modelo em **Configurações**: a sua conta do Claude ou uma chave do
DeepSeek. O programa do Claude é baixado na primeira subida, em segundo plano; o painel funciona enquanto isso.

Para trocar a senha: `docker compose exec revy revy senha`.

Para escolher antes, ponha num arquivo `.env` ao lado do `compose.yml`:

| Variável | O que é | Sem ela |
| --- | --- | --- |
| `REVY_DONO` | seu nome; vira o usuário do painel | `dono` |
| `REVY_EMAIL` | assina o histórico do workspace | `<usuário>@revy.local` |
| `REVY_SENHA` | senha do painel, 10 caracteres ou mais | a Revy gera uma |
| `REVY_PORTA` | porta no seu computador | `8787` |
| `TZ` | fuso das rotinas | `America/Sao_Paulo` |

As três primeiras só valem na primeira subida.

## Ver com dados fictícios

```sh
REVY_DEMO=1 REVY_PORTA=8788 docker compose -p revy-demo up -d
docker compose -p revy-demo logs -f revy
```

É uma instalação à parte, em http://localhost:8788, com a história de [`demo.md`](demo.md). Para apagar só ela:
`docker compose -p revy-demo down -v`.

## Numa VPS

O painel só atende o próprio computador. Do seu, abra um túnel e use http://localhost:8787:

```sh
ssh -L 8787:127.0.0.1:8787 usuario@sua-vps
```

Não troque o `127.0.0.1` do `compose.yml` para abrir a porta na internet: sem HTTPS, a senha passa aberta.

## Dia a dia

```sh
docker compose stop             # para; os dados ficam
docker compose up -d            # liga
git pull && docker compose up -d --build    # atualiza
docker compose exec revy tail -n 50 /home/revy/brain/.git/brain-servico-gateway.log   # ou -painel, -timer, -backup
```

`docker compose down` também não apaga nada. **`docker compose down -v` apaga tudo**, inclusive os backups.

## Backup

Um por dia, cifrado, no volume `backups`: workspace, banco, conversas e logins. Ele mora no mesmo computador, então copie
para outro lugar, junto com a chave. Sem a chave, o backup não abre.

```sh
docker compose exec revy revy chave          # guarde num gerenciador de senhas
docker compose exec revy revy backup         # um agora, sem esperar o do dia
docker compose cp revy:/backups ./backups    # copia para esta pasta
```

## Restaurar, ou mudar de computador

No computador novo, com a pasta do motor e o arquivo em `./backups`:

```sh
docker compose stop revy        # se ela já estiver de pé aqui
chmod a+r backups/*.gbb         # só no Linux: a Revy lê o arquivo como outro usuário
docker compose run --rm -v "$PWD/backups:/entrada:ro" revy restaurar /entrada/<arquivo>.tgz.gbb
docker compose up -d
```

Ela pede a chave. O usuário e a senha do painel voltam a ser os do backup. Se já existe uma instalação aqui, o comando
recusa; com `--substituir` no fim, ele guarda um backup do que havia e põe o outro no lugar. A primeira subida depois
disso demora uns minutos a mais.

## O que ainda não vem

- Endereço próprio com HTTPS.
- O navegador em que os agentes usam os seus logins, e o agente Desenvolvedor (falta o `gh` na imagem).
- Imagem pronta para baixar: por enquanto ela é montada na sua máquina.
