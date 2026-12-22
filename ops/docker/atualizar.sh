#!/bin/sh
# Atualiza a Revy do Docker, na máquina (não dentro do container): código, imagem, backup e subida. Serve à mão ou no cron:
#   30 4 * * * /pasta/do/motor/ops/docker/atualizar.sh >> "$HOME/revy-atualizar.log" 2>&1
# Fica fora do container de propósito: atualizar por dentro pediria o socket do Docker. Guia: docs/docker.md.
set -eu
PATH="$PATH:/usr/local/bin" # o Docker do Mac, que o cron não acha
cd "$(dirname "$0")/../.."

parar() { echo "$(date '+%F %T') $1" >&2; exit 1; }
dizer() { echo "$(date '+%F %T') $1"; }

# Numa função: o git troca este arquivo no meio, e assim o sh já o leu inteiro.
atualizar() {
  container=$(docker compose ps -q revy) || parar "o Docker não respondeu; nada mudou"
  if [ -z "$container" ]; then dizer "a Revy está parada; não mexi em nada"; exit 0; fi
  antes=$(docker inspect -f '{{.Image}}' "$container")

  git pull -q --ff-only || parar "não consegui trazer o código novo; nada mudou. Se você editou arquivos do motor, veja com git status"

  imagem=$(docker compose config --images preparar)
  if [ "$imagem" = revy:local ]; then docker compose build -q || parar "a imagem nova não montou; a Revy segue na versão de antes"
  else docker compose pull -q || parar "não baixei a imagem nova; a Revy segue na versão de antes"; fi
  depois=$(docker image inspect -f '{{.Id}}' "$imagem")

  # As migrações do banco só andam para a frente: a volta é este backup.
  # Com a Revy quebrada não há o que guardar: ele falharia, ou cobriria o backup bom de hoje.
  if [ "$antes" != "$depois" ] && [ "$(docker inspect -f '{{.State.Health.Status}}' "$container")" != healthy ]; then
    dizer "a versão de agora não está respondendo: sigo sem backup novo, e o último continua guardado"
  elif [ "$antes" != "$depois" ]; then
    docker compose exec -T revy revy backup || parar "o backup falhou, então não atualizei; a Revy segue na versão de antes"
  fi
  docker compose up -d --wait --wait-timeout 600 || parar "a Revy não ficou de pé depois da atualização; veja: docker compose logs revy"
  if [ "$antes" = "$depois" ]; then dizer "já estava na última versão"; exit 0; fi
  docker image rm "$antes" > /dev/null 2>&1 || true # outra instalação nesta máquina pode estar usando
  dizer "Revy atualizada"
  exit 0
}
atualizar
