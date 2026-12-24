#!/bin/sh
# Atualiza a Revy do Docker, na máquina (não dentro do container): código, imagem, backup e subida. Serve à mão ou no cron:
#   30 4 * * * /pasta/do/motor/ops/docker/atualizar.sh >> "$HOME/revy-atualizar.log" 2>&1
# Fica fora do container de propósito: atualizar por dentro pediria o socket do Docker. Guia: docs/docker.md.
set -eu
PATH="$PATH:/usr/local/bin" # o Docker do Mac, que o cron não acha
cd "$(dirname "$0")/../.."
# Sem isto cada montagem sai com outra identidade mesmo sem nada novo (a atestação leva a hora), e a Revy reiniciaria toda noite.
export BUILDX_NO_DEFAULT_ATTESTATIONS=1

# Cada frase vem nas duas línguas; vale o REVY_IDIOMA do .env, como na instalação; sem ele, inglês.
idioma=en
if grep -Eq '^REVY_IDIOMA=["'"'"']?pt' .env 2> /dev/null; then idioma=pt; fi
fala() { if [ "$idioma" = pt ]; then echo "$(date '+%F %T') $1"; else echo "$(date '+%F %T') $2"; fi; }
parar() { fala "$1" "$2" >&2; exit 1; }
dizer() { fala "$1" "$2"; }
# Numa função: o git troca este arquivo no meio, e assim o sh já o leu inteiro.
atualizar() {
  container=$(docker compose ps -q revy) || parar "o Docker não respondeu; nada mudou" \
      "Docker did not answer; nothing changed"
  if [ -z "$container" ]; then dizer "o Revy Agents está parado; não mexi em nada" \
      "Revy Agents is stopped; nothing was changed"; exit 0; fi
  antes=$(docker inspect -f '{{.Image}}' "$container")

  git pull -q --ff-only || parar "não consegui trazer o código novo; nada mudou. Se você editou arquivos do motor, veja com git status" \
      "couldn't bring the new code; nothing changed. If you edited files in the engine, check with git status"

  imagem=$(docker compose config --images preparar)
  if [ "$imagem" = revy:local ]; then docker compose build -q || parar "a imagem nova não montou; o Revy Agents segue na versão de antes" \
      "the new image did not build; Revy Agents stays on the previous version"
  else docker compose pull -q || parar "não baixei a imagem nova; o Revy Agents segue na versão de antes" \
      "couldn't download the new image; Revy Agents stays on the previous version"; fi
  depois=$(docker image inspect -f '{{.Id}}' "$imagem")

  # As migrações do banco só andam para a frente: a volta é este backup.
  # Com a Revy quebrada não há o que guardar: ele falharia, ou cobriria o backup bom de hoje.
  if [ "$antes" != "$depois" ] && [ "$(docker inspect -f '{{.State.Health.Status}}' "$container")" != healthy ]; then
    dizer "a versão de agora não está respondendo: sigo sem backup novo, e o último continua guardado" \
      "the current version is not answering: continuing without a new backup; the last one is still kept"
  elif [ "$antes" != "$depois" ]; then
    docker compose exec -T revy revy backup || parar "o backup falhou, então não atualizei; o Revy Agents segue na versão de antes" \
      "the backup failed, so nothing was updated; Revy Agents stays on the previous version"
  fi
  docker compose up -d --wait --wait-timeout 600 || parar "o Revy Agents não ficou de pé depois da atualização; veja: docker compose logs revy" \
      "Revy Agents did not come up after the update; see: docker compose logs revy"
  if [ "$antes" = "$depois" ]; then dizer "já estava na última versão" \
      "already on the latest version"; exit 0; fi
  docker image rm "$antes" > /dev/null 2>&1 || true # outra instalação nesta máquina pode estar usando
  dizer "Revy Agents atualizado" \
      "Revy Agents updated"
  exit 0
}
atualizar
