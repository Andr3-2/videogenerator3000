#!/bin/bash
# VIDEO GENERATOR 3000: install or update on a Mac, with one command in Terminal:
#   curl -fsSL https://raw.githubusercontent.com/Andr3-2/videogenerator3000/main/scripts/install-mac.sh | bash
# Needs Docker Desktop (running). No GitHub account or git needed: it downloads the code as an archive.
# The app goes in ~/vg3000 (change with VG_DIR=...). Running it again updates the code and keeps your .env and data.
set -euo pipefail

REPO="Andr3-2/videogenerator3000"
BRANCH="${VG_BRANCH:-main}"
# Careful when changing VG_DIR: docker-compose.yml fixes the Docker Compose project name (`name: vg3000`), so the
# project, its containers and its data volumes (database, Redis, media) don't depend on the folder. A new folder keeps
# the same songs and videos, but gets a fresh .env (keys copied from .env.example, so add yours again) and its own
# watch/ folder, and starting it replaces the containers of an install in another folder (they can't run side by side).
# If `name:` is ever removed from docker-compose.yml, the project is named after the folder instead, and a new folder
# then starts with empty data.
DIR="${VG_DIR:-$HOME/vg3000}"
COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.cpu.yml)

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

[ "$(uname)" = "Darwin" ] || die "This installer is for macOS. On Windows or Linux, see the README."

say "Checking Docker…"
if ! command -v docker >/dev/null 2>&1; then
  die "Docker Desktop isn't installed. Get it from https://www.docker.com/products/docker-desktop/ (pick Apple chip or Intel chip to match your Mac), open it once, then run this command again."
fi
if ! docker info >/dev/null 2>&1; then
  open -a Docker 2>/dev/null || true
  printf 'Starting Docker Desktop'
  for _ in $(seq 1 60); do
    docker info >/dev/null 2>&1 && break
    printf '.'
    sleep 3
  done
  echo
  docker info >/dev/null 2>&1 || die "Docker Desktop isn't running. Open it, wait until it says it's running, then run this command again."
fi
version=$(docker compose version --short 2>/dev/null | sed 's/^v//') || die "Docker Compose is missing. Update Docker Desktop, then run this again."
IFS=. read -r major minor _ <<<"$version"
if [ "${major:-0}" -lt 2 ] || { [ "$major" -eq 2 ] && [ "${minor:-0}" -lt 24 ]; }; then
  die "Docker Compose $version is too old (2.24 or newer needed). Update Docker Desktop, then run this again."
fi

say "Downloading the app into $DIR…"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/heads/$BRANCH" | tar -xz -C "$tmp" \
  || die "Couldn't download the code. Check your internet connection, and that the repository is public."
src=$(find "$tmp" -mindepth 1 -maxdepth 1 -type d | head -n 1)
mkdir -p "$DIR"
# Update in place: replace the code, keep what's yours (.env, the watched clip folder).
rsync -a --delete --exclude '.env' --exclude 'watch/' "$src/" "$DIR/"
mkdir -p "$DIR/watch"
cd "$DIR"

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example. Add your keys there later (see the README and Settings in the app)."
fi
# Docker refuses to start the analyzer if it asks for more CPUs than Docker Desktop has. Use up to 8.
cpus=$(docker info --format '{{.NCPU}}' 2>/dev/null || echo 4)
[ "$cpus" -gt 8 ] && cpus=8
if grep -q '^ANALYZER_CPUS=' .env; then
  sed -i '' "s/^ANALYZER_CPUS=.*/ANALYZER_CPUS=$cpus/" .env
else
  printf '\n# CPUs the analyzer may use (set by the Mac installer from what Docker Desktop has)\nANALYZER_CPUS=%s\n' "$cpus" >>.env
fi

say "Building and starting (the first time takes a while: it downloads and builds everything)…"
"${COMPOSE[@]}" up -d --build

say "Waiting for the app…"
for _ in $(seq 1 60); do
  if curl -fsS -o /dev/null http://localhost:3000; then
    open http://localhost:3000
    say "Done: VIDEO GENERATOR 3000 runs at http://localhost:3000"
    echo "To update later, run the same command again. To stop it: cd \"$DIR\" && docker compose -f docker-compose.yml -f docker-compose.cpu.yml down"
    exit 0
  fi
  sleep 5
done
die "The app didn't answer at http://localhost:3000 yet. Check with: cd \"$DIR\" && docker compose -f docker-compose.yml -f docker-compose.cpu.yml logs web"
