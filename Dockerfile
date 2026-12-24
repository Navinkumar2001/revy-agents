# O Revy Agents num container. Guia: docs/docker.md
# O binário da imagem oficial traz uma permissão de arquivo (abrir porta baixa) que um container sem privilégio se recusa a
# executar, e de que o Docker não precisa. Copiar a tira.
FROM caddy:2.11.9-alpine AS caddy
RUN cp /usr/bin/caddy /caddy

FROM cloudflare/cloudflared:2026.12.2 AS cloudflared

FROM node:24-bookworm-slim

# O pg_dump tem de ser da versão do servidor (16), e o Debian 12 só traz a 15.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && curl -fsSL -o /usr/share/keyrings/pgdg.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
 && echo "deb [signed-by=/usr/share/keyrings/pgdg.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
 && curl -fsSL -o /usr/share/keyrings/github-cli.gpg https://cli.github.com/packages/githubcli-archive-keyring.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/github-cli.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends gh git jq novnc postgresql-client-16 procps python3 python3-venv ripgrep tzdata websockify x11vnc xvfb \
 && mkdir -p -m 1777 /tmp/.X11-unix \
 && rm -rf /var/lib/apt/lists/*

# Os volumes nascem com o dono destas pastas. O motor é do usuário porque o OpenClaw e as logos gravam dentro dele.
RUN usermod --login revy --home /home/revy --move-home node \
 && groupmod --new-name revy node \
 && mkdir -p /app /segredos /backups /ms-playwright \
 && chown revy:revy /app /segredos /backups

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY --from=caddy /caddy /usr/local/bin/caddy
COPY --from=cloudflared /usr/local/bin/cloudflared /usr/local/bin/cloudflared
USER revy

COPY --chown=revy:revy package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit --cache /tmp/npm && rm -rf /tmp/npm

USER root
RUN node node_modules/playwright-core/cli.js install --with-deps chromium && rm -rf /var/lib/apt/lists/* /tmp/*
USER revy

# Só o que o instalador do OpenClaw importa: mexer no resto do motor não o baixa de novo.
COPY --chown=revy:revy ops/comum ops/comum
COPY --chown=revy:revy ops/operacao/instalar-runtime.mjs ops/operacao/
RUN npm_config_cache=/tmp/npm node -e "import('/app/ops/operacao/instalar-runtime.mjs').then((m) => console.log(m.instalarRuntime()))" && rm -rf /tmp/npm

COPY --chown=revy:revy . .
# --chmod: um commit feito no Windows perde a permissão de executar, e sem ela o container não sobe.
COPY --chmod=755 ops/docker/revy ops/docker/chromium-revy /usr/local/bin/
COPY ops/docker/Caddyfile /etc/caddy/Caddyfile
# Sem --chown: esta pasta é do root, e é ele estar nela que prova o bilhete ao painel (site/servidor/bilhete.mjs).
COPY ops/docker/entrar.mjs /var/lib/revy/

ENV NODE_ENV=production \
    BRAIN_MOTOR=/app \
    BRAIN_WORKSPACE=/home/revy/brain \
    BRAIN_SUPERVISOR=docker \
    CHROME_PATH=/usr/local/bin/chromium-revy \
    PAINEL_HOST=0.0.0.0 \
    TZ=America/Sao_Paulo
EXPOSE 8787 8788
ENTRYPOINT ["revy"]
CMD ["subir"]
