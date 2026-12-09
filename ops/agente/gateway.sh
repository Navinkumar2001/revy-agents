#!/usr/bin/env bash
# Sobe o gateway do brain na máquina de desenvolvimento, ou roda um comando do
# OpenClaw no mesmo perfil.
#
#   ops/agente/gateway.sh                 sobe o gateway (fica em primeiro plano)
#   ops/agente/gateway.sh models list     qualquer comando do openclaw, no perfil do brain
#
# A config do perfil é gerada de config/pessoas.json por ops/agente/config.mjs a cada subida.
# BRAIN_PERFIL troca o perfil; BRAIN_CONFIG aponta um arquivo de config pronto, que
# é copiado como está em vez de gerar (usado no spike e nos evals).
#
# Código vem do motor (a pasta deste script, ../..); dados e segredos (.env) vêm do workspace
# (BRAIN_WORKSPACE, senão a mesma pasta). O estado fica em ~/.openclaw, fora do repo.
#
# Plugins oficiais de fora, instalados à parte na mesma versão do gateway (`gateway.sh plugins install <pacote>@<versão>`):
#   @openclaw/groq-provider@<versão>   sempre
#   @openclaw/parallel-plugin@<versão> sempre (busca na web sem chave). Na primeira instalação a config ainda pede
#                                      o plugin; instale com BRAIN_CONFIG_GERAR=0 e sem tools.web.search.provider.
#   @openclaw/whatsapp@<versão>        só onde o módulo whatsapp está ligado e alguém tem número
set -euo pipefail

MOTOR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WS="$(cd "${BRAIN_WORKSPACE:-$MOTOR}" && pwd)"
# Sem BRAIN_PERFIL: perfil padrão do OpenClaw, estado em ~/.openclaw (mantém sessões e credenciais).
PERFIL="${BRAIN_PERFIL:-}"
PERFIL_ARGS=()
[ -n "$PERFIL" ] && PERFIL_ARGS=(--profile "$PERFIL")

# OpenClaw 2026.9.9 exige Node >= 24.16: o Node do sistema serve.
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>24||(a===24&&b>=16)?0:1)' || { echo "precisa de Node >= 24.16" >&2; exit 1; }

[ -f "$WS/.env" ] || { echo "falta $WS/.env (modelo em $MOTOR/.env.example)" >&2; exit 1; }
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
node --input-type=module -e 'import { pathToFileURL } from "node:url"; const { lerModelo, CHAVES_MODELO } = await import(pathToFileURL(process.argv[1]+"/ops/agente/modelo.mjs")); const nome=CHAVES_MODELO[lerModelo(process.argv[2]).primary.split("/")[0]]; if(!process.env[nome]?.trim()){console.error(`falta ${nome} para o modelo escolhido`);process.exit(1);}' "$MOTOR" "$WS"

if command -v cygpath >/dev/null 2>&1; then
  export BRAIN_MOTOR="$(cygpath -m "$MOTOR")"
  export BRAIN_WORKSPACE="$(cygpath -m "$WS")"
  ESTADO="$(cygpath -m "$HOME")/.openclaw${PERFIL:+-$PERFIL}"
else
  export BRAIN_MOTOR="$MOTOR"
  export BRAIN_WORKSPACE="$WS"
  ESTADO="$HOME/.openclaw${PERFIL:+-$PERFIL}"
fi

# Uma instalação deste perfil pode usar runtime próprio, sem trocar o OpenClaw pessoal.
if [ -x "$ESTADO/runtime/node_modules/.bin/openclaw" ]; then
  PATH="$ESTADO/runtime/node_modules/.bin:$PATH"
fi

# Área privada de cada perfil, fora do repo (usada pela config do spike).
export BRAIN_PRIVADO="$ESTADO/privado"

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
  NOVA="$(mktemp "$ESTADO/openclaw.json.XXXXXX")"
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
  exec openclaw "${PERFIL_ARGS[@]}" gateway
fi
exec openclaw "${PERFIL_ARGS[@]}" "$@"
