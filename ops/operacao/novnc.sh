#!/usr/bin/env bash
# Ponte para ver e controlar o navegador do brain pelo browser: x11vnc espelha a tela virtual
# (Xvfb :99, serviço `xvfb`) e o websockify serve o noVNC em 127.0.0.1:6080. Só escuta em
# localhost; o acesso de fora vai por túnel, nunca aberto. Se um dos dois cai, o script sai e
# o systemd (Restart=always) sobe os dois de novo.
set -euo pipefail

# Os dois serviços sobem juntos: sem a tela pronta o x11vnc sai na hora.
for _ in $(seq 50); do [ -S /tmp/.X11-unix/X99 ] && break; sleep 0.1; done
x11vnc -display :99 -localhost -forever -nopw &
websockify --web /usr/share/novnc 127.0.0.1:6080 localhost:5900 &

trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
trap 'exit 143' TERM INT
wait -n
