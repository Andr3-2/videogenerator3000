#!/bin/bash
# VIDEO GENERATOR 3000: install or update on macOS or Linux, with one command in a terminal:
#   curl -fsSL https://raw.githubusercontent.com/Andr3-2/videogenerator3000/main/scripts/install.sh | bash
# Needs Docker (Docker Desktop on a Mac; Docker Engine with the Compose plugin, or Docker Desktop, on Linux) and curl.
# No GitHub account or git needed: it downloads the code as an archive.
# The app goes in ~/vg3000 (change with VG_DIR=...). Running it again updates the code and keeps your .env and data.
# On Linux with an NVIDIA GPU that Docker can use, the analyzer runs on it; otherwise on the CPU. VG_GPU=0 or VG_GPU=1
# forces one or the other.
#
# Write variables as ${NAME} in text: bash in a non-UTF-8 locale reads the bytes of a character like … right after
# $NAME as part of the name, and with set -u stops with "unbound variable" (src/lib/install-script.test.ts checks).
set -euo pipefail

REPO="Andr3-2/videogenerator3000"
BRANCH="${VG_BRANCH:-main}"
# Careful when changing VG_DIR: docker-compose.yml fixes the Docker Compose project name (`name: vg3000`), so the
# project, its containers and its data volumes (database, Redis, media) don't depend on the folder. A new folder keeps
# the same songs and videos, but gets a fresh .env (keys copied from .env.example, so add yours again) and its own
# watch/ folder, and starting it replaces the containers of an install in another folder (they can't run side by side).
# If `name:` is ever removed from docker-compose.yml, the project is named after the folder instead, and a new folder
# then starts with empty data.
DIR="${VG_DIR:-${HOME}/vg3000}"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

case "$(uname)" in
  Darwin) OS=mac ;;
  Linux) OS=linux ;;
  *) die "This installer is for macOS and Linux. On Windows, see the README." ;;
esac

open_url() {
  if [ "${OS}" = mac ]; then open "$1" 2>/dev/null || true
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$1" >/dev/null 2>&1 || true
  fi
}

say "Checking Docker..."
command -v curl >/dev/null 2>&1 || die "curl isn't installed. Install it (for example: sudo apt install curl), then run this again."
command -v tar >/dev/null 2>&1 || die "tar isn't installed. Install it, then run this again."
if ! command -v docker >/dev/null 2>&1; then
  if [ "${OS}" = mac ]; then
    die "Docker Desktop isn't installed. Get it from https://www.docker.com/products/docker-desktop/ (pick Apple chip or Intel chip to match your Mac), open it once, then run this command again."
  fi
  die "Docker isn't installed. Install Docker Engine and its Compose plugin (https://docs.docker.com/engine/install/), then run this command again."
fi
if ! docker info >/dev/null 2>&1; then
  if [ "${OS}" = mac ]; then
    open -a Docker 2>/dev/null || true
    printf 'Starting Docker Desktop'
    for _ in $(seq 1 60); do
      docker info >/dev/null 2>&1 && break
      printf '.'
      sleep 3
    done
    echo
    docker info >/dev/null 2>&1 || die "Docker Desktop isn't running. Open it, wait until it says it's running, then run this command again."
  elif docker info 2>&1 | grep -qi "permission denied"; then
    die "Your user can't use Docker yet. Run: sudo usermod -aG docker \"\${USER}\"  then log out and back in (or restart), and run this command again."
  else
    die "Docker isn't running. Start it (for example: sudo systemctl start docker), then run this command again."
  fi
fi
version=$(docker compose version --short 2>/dev/null | sed 's/^v//') || true
if [ -z "${version}" ]; then
  if [ "${OS}" = mac ]; then die "Docker Compose is missing. Update Docker Desktop, then run this again."; fi
  die "Docker Compose (the 'docker compose' command) is missing. Install the Compose plugin (for example: sudo apt install docker-compose-plugin, or docker-compose-v2 on Ubuntu's own Docker), then run this again."
fi
IFS=. read -r major minor _ <<<"${version}"
if [ "${major:-0}" -lt 2 ] || { [ "${major}" -eq 2 ] && [ "${minor:-0}" -lt 24 ]; }; then
  die "Docker Compose ${version} is too old (2.24 or newer needed). Update Docker, then run this again."
fi

# The analyzer on an NVIDIA GPU when Docker can use one (Linux with the NVIDIA Container Toolkit), else on the CPU.
gpu=0
if [ "${OS}" = linux ] && command -v nvidia-smi >/dev/null 2>&1 && docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q nvidia; then gpu=1; fi
[ -n "${VG_GPU:-}" ] && gpu="${VG_GPU}"
if [ "${gpu}" = 1 ]; then
  COMPOSE=(docker compose -f docker-compose.yml)
  setup="NVIDIA GPU"
else
  COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.cpu.yml)
  setup="CPU"
fi

say "Downloading the app into ${DIR}..."
# Never empty a folder that isn't an install of the app (VG_DIR set to a folder with other things in it).
if [ -d "${DIR}" ] && [ -n "$(ls -A "${DIR}")" ] && [ ! -f "${DIR}/docker-compose.yml" ]; then
  die "${DIR} already has other files in it. Pick an empty or new folder with VG_DIR=..., or move them away."
fi
tmp=$(mktemp -d)
trap 'rm -rf "${tmp}"' EXIT
curl -fsSL "https://codeload.github.com/${REPO}/tar.gz/refs/heads/${BRANCH}" | tar -xz -C "${tmp}" \
  || die "Couldn't download the code. Check your internet connection, and that the repository is public."
src=$(find "${tmp}" -mindepth 1 -maxdepth 1 -type d | head -n 1)
mkdir -p "${DIR}"
# Update in place: replace the code, keep what's yours (.env, the watched clip folder). No rsync needed.
find "${DIR}" -mindepth 1 -maxdepth 1 ! -name .env ! -name watch -exec rm -rf {} +
[ -d "${DIR}/watch" ] && rm -rf "${src}/watch"
cp -R "${src}/." "${DIR}/"
mkdir -p "${DIR}/watch"
cd "${DIR}"

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example. Add your keys there later (see the README and Settings in the app)."
fi
# Docker refuses to start the analyzer if it asks for more CPUs than Docker has. Use up to 8.
cpus=$(docker info --format '{{.NCPU}}' 2>/dev/null || echo 4)
[ "${cpus}" -gt 8 ] && cpus=8
if grep -q '^ANALYZER_CPUS=' .env; then
  # -i.bak works with both macOS's and GNU sed.
  sed -i.bak "s/^ANALYZER_CPUS=.*/ANALYZER_CPUS=${cpus}/" .env && rm -f .env.bak
else
  printf '\n# CPUs the analyzer may use (set by the installer from what Docker has)\nANALYZER_CPUS=%s\n' "${cpus}" >>.env
fi

say "Building and starting with the ${setup} setup (the first time takes a while: it downloads and builds everything)..."
"${COMPOSE[@]}" up -d --build

say "Waiting for the app..."
for _ in $(seq 1 60); do
  if curl -fsS -o /dev/null http://localhost:3000; then
    open_url http://localhost:3000
    say "Done: VIDEO GENERATOR 3000 runs at http://localhost:3000"
    echo "To update later, run the same command again. To stop it: cd \"${DIR}\" && ${COMPOSE[*]} down"
    exit 0
  fi
  sleep 5
done
die "The app didn't answer at http://localhost:3000 yet. Check with: cd \"${DIR}\" && ${COMPOSE[*]} logs web"
