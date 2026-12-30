# Shared by backup.sh and restore.sh, not meant to be run on its own.
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
data_dir="$project_dir/data"
image=mundwerk:local

fail() {
  echo "Fehler: $*" >&2
  exit 1
}

# Reads single values instead of sourcing .env, which would run it as root.
setting() {
  local value=""
  if [[ -f "$project_dir/.env" ]]; then
    value="$(sed -n "s/^$1=//p" "$project_dir/.env" | tail -n 1)"
  fi
  echo "${!1:-${value:-$2}}"
}

backup_dir="$(setting MUNDWERK_BACKUP_DIR /var/backups/mundwerk)"
keep_days="$(setting MUNDWERK_BACKUP_DAYS 14)"

[[ $EUID -eq 0 ]] || fail "Bitte als root ausführen."
[[ "$backup_dir" == /* ]] || fail "MUNDWERK_BACKUP_DIR muss mit / anfangen."
[[ -d "$data_dir" ]] || fail "Der Datenordner $data_dir fehlt."
docker image inspect "$image" > /dev/null 2>&1 ||
  fail "Docker antwortet nicht oder das Image $image fehlt. Abhilfe: docker compose build"

install -d -o 1000 -g 1000 -m 700 "$backup_dir"

# A backup during a restore would save half of each state.
exec 9> /run/lock/mundwerk-backup.lock
flock -n 9 || fail "Es läuft schon ein Backup oder eine Wiederherstellung."

# Runs in a container of its own, so it does not matter whether the app is running.
backup_tool() {
  docker run --rm --init --network none --read-only --cap-drop ALL \
    --security-opt no-new-privileges --user 1000:1000 \
    --memory 256m --cpus 0.5 --cpu-shares 256 \
    -v "$data_dir:/data" -v "$backup_dir:/backups" \
    -e "KEEP_DAYS=$keep_days" -e BACKUP_DIR=/backups \
    "$image" node server/src/backup-cli.ts "$@"
}
