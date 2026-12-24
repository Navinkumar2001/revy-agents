#!/bin/bash
# O Revy Agents num servidor novo, com HTTPS. Ubuntu 24.04, 4 GB de memória. Guia: docs/instalar.md.
#
#   curl -fsSL https://raw.githubusercontent.com/gacherubini/revy-agents/main/ops/instalar-vps.sh | sudo bash
#
# Serve no terminal e colado no campo de cloud-init do provedor. Opções, depois de `bash -s --`:
#   --dominio painel.exemplo.com   o seu endereço; sem ele, <ip>.sslip.io
#   --idioma pt                    en ou pt; sem ele, en
#   --ensaio                       para testar num container: instala, mas não mexe no firewall nem no sistema, e só sobe se houver Docker
#
# Rodar de novo completa o que faltou, sem trocar nada do que já existe, e mostra outro código se ainda não há conta.
# Não pede nem mostra senha: o código que ele mostra só cria a primeira conta, uma vez, por 24 horas.
set -Eeuo pipefail
umask 022 # os arquivos do clone vão para a imagem, onde outro usuário os lê

REPO=https://github.com/gacherubini/revy-agents.git
PASTA=/opt/revy
LOG=/var/log/revy-instalar.log
ENTRADA=/root/revy-entrada.txt # só do root: o que a tela do servidor mostra enquanto não há conta
idioma=en dominio='' ensaio=''

fala() { if [ "$idioma" = pt ]; then echo "$1"; else echo "$2"; fi; }
parar() { trap - ERR; fala "$1" "$2" >&2; exit 1; }
quieto() { "$@" >> "$LOG" 2>&1 < /dev/null; }
so_do_root() { install -m 600 /dev/null "$1"; }
apt() { quieto apt-get -q -y -o DPkg::Lock::Timeout=600 "$@"; } # no primeiro boot o próprio Ubuntu usa o apt
rodando() { [ -n "$(docker compose ps -q --status running revy 2> /dev/null)" ]; }
# O painel ainda aceita criar conta: 200. Já tem: 404.
criar() { docker compose exec -T revy curl -s -o /dev/null --max-time 5 -w '%{http_code}' http://127.0.0.1:8787/entrar/criar 2>> "$LOG" < /dev/null || true; }

opcoes() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --dominio) dominio=$(printf %s "${2:-}" | tr '[:upper:]' '[:lower:]'); shift ;;
      --idioma) idioma=${2:-}; shift ;;
      --ensaio) ensaio=1 ;;
      *) parar "opção desconhecida: $1" "unknown option: $1" ;;
    esac
    shift || parar "falta o valor da última opção" "the last option needs a value"
  done
  case "$idioma" in en | pt) ;; *) idioma=en; parar "" "--idioma is en or pt" ;; esac
  if [ -n "$dominio" ] && ! [[ $dominio =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$ ]]; then
    parar "--dominio é só o nome, como painel.exemplo.com" "--dominio is just the name, like panel.example.com"
  fi
}

conferir_servidor() {
  [ "$(id -u)" = 0 ] || parar "rode como root, com sudo" "run this as root, with sudo"
  local ID='' VERSION_ID='' memoria disco
  # shellcheck disable=SC1091
  . /etc/os-release
  [ "$ID $VERSION_ID" = "ubuntu 24.04" ] || parar "este instalador é para o Ubuntu 24.04; aqui é $ID $VERSION_ID" "this installer is for Ubuntu 24.04; this is $ID $VERSION_ID"
  rodando_antes=''
  if [ -d "$PASTA/.git" ] && cd "$PASTA" && rodando; then rodando_antes=1; return; fi
  memoria=$(awk '/^MemTotal/ { print int($2 / 1024) }' /proc/meminfo)
  [ "$memoria" -ge 3400 ] || [ -n "$ensaio" ] || parar "este servidor tem $memoria MB de memória; precisa de 4 GB" "this server has $memoria MB of memory; it needs 4 GB"
  disco=$(df -Pm /var | awk 'NR == 2 { print $4 }')
  [ "$disco" -ge 15000 ] || parar "sobram $disco MB no disco; precisa de 15 GB" "$disco MB left on the disk; it needs 15 GB"
}

instalar_docker() {
  if docker compose version > /dev/null 2>&1; then return; fi
  # Trocar o Docker de quem já usa um derrubaria os containers da pessoa.
  if command -v docker > /dev/null; then parar "há um Docker sem o Compose 2 aqui; instale o plugin docker-compose e rode de novo" "there is a Docker without Compose 2 here; install the docker-compose plugin and run this again"; fi
  install -m 0755 -d /etc/apt/keyrings
  quieto curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  cat > /etc/apt/sources.list.d/docker.sources << FONTE
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: noble
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
FONTE
  apt update
  apt install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
}

proteger_servidor() {
  local portas porta
  mkdir -p /run/sshd # sem ela o sshd -T não responde antes da primeira conexão
  # A porta do SSH de quem a mudou fica aberta também: ligar o firewall não pode trancar a pessoa do lado de fora.
  portas=$({ echo 22; { sshd -T 2> /dev/null || true; } | awk '$1 == "port" { print $2 }'; } | sort -un)
  if [ -n "$ensaio" ]; then
    fala "   ensaio: abriria só as portas ${portas//$'\n'/, }, 80 e 443" "   ensaio: would open only ports ${portas//$'\n'/, }, 80 and 443"
    return
  fi
  for porta in $portas 80 443; do quieto ufw allow "$porta/tcp"; done
  quieto ufw --force enable
  printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
  quieto systemctl enable --now unattended-upgrades
}

ip_publico() {
  local ip
  ip=$(ip -4 route get 1.1.1.1 2> /dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p') || true
  # Em algumas nuvens a máquina só conhece o IP interno.
  if ! [[ $ip =~ ^[0-9] ]] || [[ $ip =~ ^(10|127|192\.168|169\.254|172\.(1[6-9]|2[0-9]|3[01])|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7]))\. ]]; then
    ip=$(curl -4fsS --max-time 15 https://checkip.amazonaws.com 2>> "$LOG") || true
  fi
  if [[ $ip =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then echo "$ip"; fi
}

# A primeira vez escreve o .env. Depois só o domínio muda, e só se a pessoa pediu outro.
configurar() {
  local ip
  if [ -f .env ] && [ -z "$dominio" ]; then
    dominio=$(sed -n 's/^REVY_DOMINIO=//p' .env | tail -1)
    [ -n "$dominio" ] || parar "falta o REVY_DOMINIO em $PASTA/.env; rode com --dominio" "REVY_DOMINIO is missing in $PASTA/.env; run this with --dominio"
    return
  fi
  ip=$(ip_publico)
  if [ -z "$dominio" ]; then
    [ -n "$ip" ] || parar "não descobri o IP público; rode com --dominio" "couldn't find the public IP; run this with --dominio"
    dominio="${ip//./-}.sslip.io"
  elif [ -n "$ip" ] && ! grep -q "^$ip " <<< "$(getent ahostsv4 "$dominio")"; then
    fala "   $dominio ainda não aponta para cá: crie o registro A com o IP $ip" "   $dominio doesn't point here yet: create an A record with the IP $ip"
  fi
  if [ -n "$ip" ] && [[ $dominio != *.sslip.io ]] && ! grep -q "^$ip " <<< "$(getent ahostsv4 "app.$dominio")"; then
    fala "   para abrir daqui os apps que o Desenvolvedor faz, crie também o registro A app.$dominio com o IP $ip e depois rode: cd $PASTA && docker compose restart revy" \
      "   to open the apps the Developer builds, also create the A record app.$dominio with the IP $ip, then run: cd $PASTA && docker compose restart revy"
  fi
  if [ -f .env ]; then
    sed -i '/^REVY_DOMINIO=/d' .env
    printf '\nREVY_DOMINIO=%s\n' "$dominio" >> .env
    return
  fi
  so_do_root .env
  printf 'REVY_DOMINIO=%s\nREVY_IDIOMA=%s\nCOMPOSE_FILE=compose.yml:compose.dominio.yml\n' "$dominio" "$idioma" > .env
}

# Quem entra no servidor pela tela do provedor vê o endereço e, enquanto não há conta, o código.
mostrar_na_entrada() {
  cat > /etc/update-motd.d/99-revy << AVISO
#!/bin/sh
case "\$(curl -s -o /dev/null --max-time 3 -w '%{http_code}' http://127.0.0.1:8787/entrar/criar)" in
  200) cat $ENTRADA ;;
  404) rm -f $ENTRADA ;;
esac
echo "Revy Agents: https://$dominio"
AVISO
  chmod 755 /etc/update-motd.d/99-revy
}

principal() {
  opcoes "$@"
  conferir_servidor
  export HOME="${HOME:-/root}" DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a # o cloud-init não dá HOME, e o apt não pode perguntar
  touch "$LOG" && chmod 600 "$LOG"
  trap '[ "$BASH_SUBSHELL" != 0 ] || parar "parou no meio; o motivo está em $LOG. Pode rodar de novo." "it stopped halfway; the reason is in $LOG. You can run it again."' ERR

  fala "1/4 Docker" "1/4 Docker"
  apt update
  apt install ca-certificates curl git ufw unattended-upgrades
  instalar_docker

  fala "2/4 Proteção do servidor" "2/4 Server protection"
  proteger_servidor

  fala "3/4 Revy Agents" "3/4 Revy Agents"
  if [ ! -d "$PASTA/.git" ]; then
    [ ! -e "$PASTA" ] || parar "$PASTA já existe e não é desta instalação; não mexi nela" "$PASTA already exists and isn't from this installation; nothing changed there"
    quieto git clone "$REPO" "$PASTA"
  fi
  cd "$PASTA"
  # Parado: a tentativa de antes não terminou, e o conserto pode já ter saído. De pé, quem atualiza é o atualizar.sh, com backup.
  [ -n "$rodando_antes" ] || quieto git pull --ff-only || true
  configurar
  quieto docker compose config --quiet

  if [ -n "$ensaio" ] && ! docker info > /dev/null 2>&1; then
    fala "ensaio: sem Docker de pé aqui, então parei antes de subir https://$dominio" "ensaio: no Docker running here, so it stopped before starting https://$dominio"
    return
  fi
  fala "4/4 Subindo (na primeira vez, uns 10 minutos)" "4/4 Starting (the first time takes about 10 minutes)"
  local montar=(--build)
  [ -z "$rodando_antes" ] || montar=()
  quieto docker compose up -d --wait --wait-timeout 900 "${montar[@]}"

  case "$(criar)" in
    200)
      so_do_root "$ENTRADA"
      docker compose exec -T -u root revy revy entrar --codigo > "$ENTRADA" 2>> "$LOG" < /dev/null
      [ -n "$ensaio" ] || mostrar_na_entrada
      echo; cat "$ENTRADA" ;;
    404)
      [ -n "$ensaio" ] || mostrar_na_entrada
      echo; fala "Já tem conta: entre em https://$dominio" "There is already an account: sign in at https://$dominio" ;;
    *) false ;;
  esac
  [ -n "$ensaio" ] || esperar_https
}

esperar_https() {
  local _
  for _ in $(seq 12); do
    if curl -fs -o /dev/null --max-time 5 "https://$dominio/saude"; then return; fi
    sleep 5
  done
  fala "O endereço ainda não abre. Confira se o provedor libera as portas 80 e 443. O motivo: cd $PASTA && docker compose exec revy revy registro dominio" \
    "The address doesn't open yet. Check that your provider allows ports 80 and 443. The reason: cd $PASTA && docker compose exec revy revy registro dominio"
}

# Na última linha: um download cortado no meio não roda pela metade.
principal "$@"
