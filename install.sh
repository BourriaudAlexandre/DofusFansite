#!/usr/bin/env bash
#
# Installe (ou met à jour) le Grimoire Retro dans un conteneur Docker,
# sur un Raspberry Pi OS 64 bits (Raspberry Pi 5) ou tout Debian/Ubuntu.
#
# Usage :
#   sudo ./install.sh               # port 8080
#   sudo ./install.sh --port 8090   # autre port
#
# Le script peut être relancé sans risque : il reconstruit simplement l'image
# avec le contenu actuel du dépôt (pensez à « git pull » avant).

set -euo pipefail

PORT=8080
DIR="$(cd "$(dirname "$0")" && pwd)"

info()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
die()   { printf '\033[1;31m[x]\033[0m %s\n' "$*" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) [[ $# -ge 2 ]] || die "--port attend un numéro"; PORT="$2"; shift ;;
    -h|--help) sed -n '3,11p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Option inconnue : $1 (voir --help)" ;;
  esac
  shift
done

[[ $EUID -eq 0 ]] || die "Lancez ce script avec sudo."
[[ "$PORT" =~ ^[0-9]+$ ]] || die "Port invalide : $PORT"

if ! command -v docker >/dev/null 2>&1; then
  info "Docker absent : installation depuis le dépôt officiel"
  # shellcheck disable=SC1091
  . /etc/os-release
  DISTRO="debian"; [[ "${ID:-}" == "ubuntu" ]] && DISTRO="ubuntu"
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$DISTRO/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$DISTRO ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin
  systemctl enable --now docker
fi

docker compose version >/dev/null 2>&1 || die "Le plugin « docker compose » est introuvable."

cd "$DIR"
echo "GRIMOIRE_PORT=$PORT" > .env
info "Construction de l'image et démarrage du conteneur"
docker compose up -d --build
docker image prune -f >/dev/null

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
info "Grimoire Retro disponible sur http://${IP:-localhost}:$PORT"
