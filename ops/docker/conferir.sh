#!/bin/sh
# Prova uma imagem recém-montada antes de publicá-la (.github/workflows/imagem.yml): sobe a Revy do zero, num projeto só
# dela, e confere painel, agentes, navegador e backup. Apaga os volumes desse projeto no fim. Usa REVY_IMAGEM, ou revy:local.
set -eu
cd "$(dirname "$0")/../.."
export COMPOSE_PROJECT_NAME=revy-conferencia
export COMPOSE_FILE=compose.yml REVY_PORTA="${CONFERIR_PORTA:-8898}" REVY_PORTA_APPS="${CONFERIR_PORTA_APPS:-8899}" REVY_DONO=teste REVY_SENHA='' REVY_DEMO='' REVY_NAVEGADOR=1 REVY_DOMINIO='' TUNNEL_TOKEN=''

fim() {
  status=$?
  # O endereço que abre o painel é o desta instalação, que some aqui, mas não precisa ficar no registro público.
  if [ "$status" != 0 ]; then docker compose logs --no-color --tail 200 | grep -vE 'senha:|password:|/entrar/' || true; fi
  docker compose down -v --timeout 45 > /dev/null 2>&1 || true
  exit "$status"
}
trap fim EXIT

docker compose up -d --wait --wait-timeout 300
curl -fsS -o /dev/null "http://127.0.0.1:$REVY_PORTA/saude"
echo "painel: ok"

n=0
until docker compose logs --no-color revy | grep -qE 'agentes: prontos|agents: ready'; do
  n=$((n + 1))
  if [ "$n" -gt 60 ]; then echo "os agentes não ficaram prontos em 5 minutos" >&2; exit 1; fi
  sleep 5
done
echo "agentes: ok"

docker compose exec -T revy chromium-revy --headless --user-data-dir=/tmp/conferir --dump-dom 'data:text/html,<p>pagina-aberta</p>' 2> /dev/null | grep -q pagina-aberta
echo "navegador: ok"

docker compose exec -T revy revy backup > /dev/null
echo "backup: ok"
