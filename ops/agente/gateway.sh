#!/usr/bin/env bash
# Sobe o gateway do brain na máquina de desenvolvimento, ou roda um comando do
# OpenClaw no mesmo perfil.
#
#   ops/agente/gateway.sh                 sobe o gateway (fica em primeiro plano)
#   ops/agente/gateway.sh models list     qualquer comando do openclaw, no perfil do brain
#   ops/agente/gateway.sh --so-config     só gera a config do perfil e sai (o turno do chat do painel)
#
# A config do perfil é gerada de config/pessoas.json por ops/agente/config.mjs a cada subida.
# BRAIN_CONFIG aponta um arquivo de config pronto, que é copiado como está em vez de gerar
# (usado no spike e nos evals).
#
# Código vem do motor (a pasta deste script, ../..); dados e segredos (.env) vêm do workspace
# (BRAIN_WORKSPACE, senão o estado/instalacao.json do motor, senão a mesma pasta). O perfil vem de
# BRAIN_PERFIL (no modo local ele não vale), senão do "perfil" do config/cliente.json; o estado fica em ~/.openclaw-<perfil>, fora do repo.
# Sem perfil vale o padrão (~/.openclaw), que é recusado no modo local (cliente.json "local": true) e
# quando o motor tem estado/instalacao.json: ops/agente/onde.mjs decide. No modo local o openclaw é só
# o do runtime do motor ($MOTOR/runtime), nunca o do PATH.
#
# Plugins oficiais de fora, instalados à parte na mesma versão do gateway (`gateway.sh plugins install <pacote>@<versão>`):
#   @openclaw/groq-provider@<versão>   sempre
#   @openclaw/parallel-plugin@<versão> sempre (busca na web sem chave). Na primeira instalação a config ainda pede
#                                      o plugin; instale com BRAIN_CONFIG_GERAR=0 e sem tools.web.search.provider.
#   @openclaw/whatsapp@<versão>        só onde o módulo whatsapp está ligado e alguém tem número
set -euo pipefail

MOTOR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

# OpenClaw 2026.9.9 exige Node >= 24.16: o Node do sistema serve.
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>24||(a===24&&b>=16)?0:1)' || { echo "precisa de Node >= 24.16" >&2; exit 1; }

# Workspace, perfil e modo local (1|0). A recusa do perfil padrão sai daqui, antes de tocar em qualquer estado.
ONDE="$(node "$MOTOR/ops/agente/onde.mjs")" || exit $?
{ read -r WS; read -r PERFIL; read -r LOCAL; } <<< "$ONDE"
WS="$(cd "$WS" && pwd)"
PERFIL_ARGS=()
if [ -n "$PERFIL" ]; then
  PERFIL_ARGS=(--profile "$PERFIL")
  # Os filhos (config.mjs, painel, scripts) acham o mesmo perfil sem reler o cliente.json.
  export BRAIN_PERFIL="$PERFIL"
fi

[ -f "$WS/.env" ] || { echo "falta $WS/.env (modelo em $MOTOR/.env.example)" >&2; exit 1; }
# Tokens do Telegram: o .env é a única fonte. O painel herda o ambiente da largada e o passa a este script; um token
# que ele guardou de antes (bot trocado ou tirado pela tela) não pode vencer o arquivo.
for V in $(compgen -v | grep '^TELEGRAM_BOT_TOKEN' || true); do unset "$V"; done
# O que já veio do ambiente vale mais que o .env: uma linha vazia lá (COMPOSIO_MCP_URL=)
# apagaria o valor que os evals passam.
AMBIENTE="$(export -p)"
set -a
# shellcheck disable=SC1091
. "$WS/.env"
set +a
eval "$AMBIENTE"
# CLAUDE_API_KEY é o nome usado no .env do piloto; o provider lê ANTHROPIC_API_KEY.
export ANTHROPIC_API_KEY="${ANTHROPIC_API_KEY:-${CLAUDE_API_KEY:-}}"
: "${OPENCLAW_GATEWAY_TOKEN:?OPENCLAW_GATEWAY_TOKEN vazia no .env}"
# Nenhum modelo conectado não impede a subida: o painel pede para conectar um.
node --input-type=module -e 'import { pathToFileURL } from "node:url"; const { credencialDoPrimario } = await import(pathToFileURL(process.argv[1]+"/ops/agente/modelo.mjs")); const c=credencialDoPrimario(process.argv[2]); if(c.estado==="falta"){console.error(`falta ${c.variavel} para o modelo escolhido`);process.exit(1);} if(c.estado==="nenhuma")console.error("aviso: nenhum modelo conectado; o gateway sobe sem modelo e o painel pede para conectar um");' "$MOTOR" "$WS"

# Caminho que o node do Windows entende (C:/...). O MinGit do app de desktop não traz o cygpath: lá a troca é à mão.
paraNode() {
  if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"
  elif [[ "$1" =~ ^/([A-Za-z])(/.*)?$ ]] && [ -n "${WINDIR:-}" ]; then printf '%s:%s\n' "${BASH_REMATCH[1]^^}" "${BASH_REMATCH[2]:-/}"
  else printf '%s\n' "$1"; fi
}
# O contrário, para o PATH do bash (C:/x vira /c/x; com "C:" o ":" quebraria o PATH).
paraBash() {
  if [[ "$1" =~ ^([A-Za-z]):[\\/](.*)$ ]]; then local resto="${BASH_REMATCH[2]//\\//}"; printf '/%s/%s\n' "${BASH_REMATCH[1],,}" "$resto"
  else printf '%s\n' "$1"; fi
}
export BRAIN_MOTOR="$(paraNode "$MOTOR")"
export BRAIN_WORKSPACE="$(paraNode "$WS")"
ESTADO="$(paraNode "$HOME")/.openclaw${PERFIL:+-$PERFIL}"

# Modo local: só o OpenClaw que o instalador pôs no motor, nunca um do PATH. Fora dele, uma instalação deste
# perfil pode usar runtime próprio, sem trocar o OpenClaw pessoal.
# O app de desktop guarda o OpenClaw na pasta de dados dele e diz onde por BRAIN_RUNTIME.
if [ "$LOCAL" = 1 ]; then
  RUNTIME="$(paraBash "${BRAIN_RUNTIME:-$MOTOR/runtime}")"
  [ -x "$RUNTIME/node_modules/.bin/openclaw" ] || { echo "falta o OpenClaw da instalação em $RUNTIME: rode node ops/operacao/instalar.mjs" >&2; exit 1; }
  PATH="$RUNTIME/node_modules/.bin:$PATH"
elif [ -x "$ESTADO/runtime/node_modules/.bin/openclaw" ]; then
  PATH="$ESTADO/runtime/node_modules/.bin:$PATH"
fi

# Área privada de cada perfil, fora do repo (usada pela config do spike).
export BRAIN_PRIVADO="$ESTADO/privado"

# O validador do painel (ops/agente/validador-config.mjs): o ambiente do `config validate`, num node que fica aberto e
# valida a config em uso a cada pedido, sem subir o CLI de novo. Não gera a config: quem pede roda --so-config antes.
# O caminho da config é o que este script escreve, com ou sem perfil.
if [ "${1:-}" = "--validador" ]; then
  [ -n "$PERFIL" ] && export OPENCLAW_PROFILE="$PERFIL"
  export OPENCLAW_STATE_DIR="$ESTADO" OPENCLAW_CONFIG_PATH="$ESTADO/openclaw.json"
  OPENCLAW_BIN="$(command -v openclaw)" || { echo "não achei o openclaw" >&2; exit 1; }
  exec node "$MOTOR/ops/agente/validador-config.mjs" "$(paraNode "$OPENCLAW_BIN")" "$(paraNode "$WS/.env")"
fi

# A config do perfil é sempre a do repo: mudança na config se faz em ops/agente/config.mjs
# ou em config/pessoas.json. Gera num arquivo temporário e só então move, para uma
# falha do node não deixar config pela metade.
mkdir -p "$ESTADO"
if [ "${BRAIN_CONFIG_GERAR:-1}" = 0 ]; then
  [ -f "$ESTADO/openclaw.json" ] || { echo "falta config gerada do gateway" >&2; exit 1; }
elif [ -n "${BRAIN_CONFIG:-}" ]; then
  # Config pronta: caminho absoluto (a dos evals, no motor) ou relativo ao workspace (a do portão de skills).
  case "$BRAIN_CONFIG" in
    /*|[A-Za-z]:*) cp "$BRAIN_CONFIG" "$ESTADO/openclaw.json" ;;
    *) cp "$WS/$BRAIN_CONFIG" "$ESTADO/openclaw.json" ;;
  esac
else
  # O nome não pode ser TEMP: no Windows essa é a variável da pasta temporária, e o OpenClaw
  # e o npm passariam a criar pastas dentro do estado (medido em 10 out 2026).
  # O prefixo brain- distingue o temporário de uma cópia openclaw.json.<algo> de quem usa o OpenClaw: o instalador aceita a
  # pasta do perfil que só tem estes (ops/operacao/instalar-donos.mjs).
  NOVA="$(mktemp "$ESTADO/openclaw.json.brain-XXXXXX")"
  trap 'rm -f "$NOVA"' EXIT
  node "$MOTOR/ops/agente/config.mjs" --raiz "$BRAIN_WORKSPACE" > "$NOVA"
  # Preserva os recibos de instalação e a revisão do OpenClaw. Sem meta o gateway
  # restaura uma config antiga; load.paths precisa ser absoluto na descoberta dos plugins, e skills.load.extraDirs
  # também (o OpenClaw só expande ~ nele).
  node --input-type=module -e 'import fs from "node:fs"; const [nova,anterior]=process.argv.slice(1); const cfg=JSON.parse(fs.readFileSync(nova,"utf8"));try{const velho=JSON.parse(fs.readFileSync(anterior,"utf8"));if(velho.meta)cfg.meta=velho.meta;if(velho.plugins?.installs)cfg.plugins.installs=velho.plugins.installs;}catch{}const abs=p=>p.replace("${BRAIN_MOTOR}",process.env.BRAIN_MOTOR).replace("${BRAIN_WORKSPACE}",process.env.BRAIN_WORKSPACE);cfg.plugins.load.paths=cfg.plugins.load.paths.map(abs);if(cfg.skills?.load?.extraDirs)cfg.skills.load.extraDirs=cfg.skills.load.extraDirs.map(abs);if(process.env.ANTHROPIC_WORKSPACE_ID)cfg.models.providers.anthropic.headers={"anthropic-workspace-id":"${ANTHROPIC_WORKSPACE_ID}"};fs.writeFileSync(nova,JSON.stringify(cfg,null,2));' "$NOVA" "$ESTADO/openclaw.json"
  # Igual à que está lá: não regrava. Cada chamada do painel passa por aqui, e regravar
  # o mesmo conteúdo fazia o gateway tentar recarregar a config (13 vezes em 2 min, 11 nov 2026).
  if cmp -s "$NOVA" "$ESTADO/openclaw.json"; then rm -f "$NOVA"; else mv "$NOVA" "$ESTADO/openclaw.json"; fi
fi

# Só a config: o painel, antes de cada turno do chat, que ele manda direto ao gateway pelo WebSocket. Gera e sai, sem
# subir o CLI do OpenClaw (uns 4 s e 200 MB por turno, medido na VPS em 20 dez 2026).
if [ "${1:-}" = "--so-config" ]; then exit 0; fi

if [ $# -eq 0 ]; then
  # Só na subida do gateway, para não sujar o stderr de cada comando.
  # A reserva não impede a subida, mas sem a chave ela não existe: provedor fora do ar = agente mudo.
  [ -n "${GROQ_API_KEY:-}" ] || echo "aviso: GROQ_API_KEY vazia no .env, áudio não será transcrito" >&2
  [ -n "${DEEPSEEK_API_KEY:-}" ] || echo "aviso: DEEPSEEK_API_KEY vazia no .env, o gateway sobe sem reserva de modelo" >&2
  # Reinstalar o OpenClaw desfaz o remendo do deepseek-v4.1-flash; reaplica antes de subir.
  OPENCLAW_BIN="$(command -v openclaw || true)"
  if [ -n "$OPENCLAW_BIN" ]; then
    PASTA_BIN="$(dirname "$OPENCLAW_BIN")"
    command -v cygpath >/dev/null 2>&1 && PASTA_BIN="$(cygpath -m "$PASTA_BIN")"
    node "$MOTOR/ops/agente/openclaw-remendo.mjs" "$PASTA_BIN" || true
  fi
  # Um gateway morto no meio da subida deixa a trava de plugins presa (este esperaria 5 minutos calado por ela) ou o banco de
  # estado com uma gravação pela metade (este não subiria nunca).
  node "$MOTOR/ops/agente/trava-dos-plugins.mjs" "$ESTADO" || true
  exec openclaw ${PERFIL_ARGS[@]+"${PERFIL_ARGS[@]}"} gateway
fi
# O bash 3.2 do Mac trata lista vazia como variável sem valor: por isso o ${...+...}.
exec openclaw ${PERFIL_ARGS[@]+"${PERFIL_ARGS[@]}"} "$@"
