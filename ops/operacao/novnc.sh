#!/usr/bin/env bash
# Ponte para ver e controlar o navegador do brain pelo browser: x11vnc espelha a tela virtual
# (Xvfb :99, serviço `xvfb`) e o websockify serve o noVNC em 127.0.0.1:6080. Só escuta em
# localhost; o acesso de fora vai por túnel, nunca aberto. A senha é sorteada a cada subida, e só o painel a entrega, ao
# dono: outro usuário da máquina, ou um site aberto no próprio navegador, não entra pela porta. Se um dos dois cai, o script sai e
# o systemd (Restart=always) sobe os dois de novo.
set -euo pipefail

# Os dois serviços sobem juntos: sem a tela pronta o x11vnc sai na hora.
for _ in $(seq 50); do [ -S /tmp/.X11-unix/X99 ] && break; sleep 0.1; done
senha="${BRAIN_WORKSPACE:-$PWD}/estado/conexoes/tela-senha"
mkdir -p "$(dirname "$senha")"
# O VNC só olha os 8 primeiros caracteres.
(umask 077; head -c 6 /dev/urandom | base64 > "$senha.novo"; mv "$senha.novo" "$senha")
x11vnc -display :99 -localhost -forever -passwdfile "$senha" &
websockify --web /usr/share/novnc 127.0.0.1:6080 localhost:5900 &

trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
trap 'exit 143' TERM INT
wait -n
