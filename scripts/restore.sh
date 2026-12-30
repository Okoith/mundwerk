#!/usr/bin/env bash
# Puts a backup back in place. Without a name it lists what there is.
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

name="${1:-}"
if [[ -z "$name" ]]; then
  echo "Vorhandene Backups (Zeiten in UTC), das neueste zuletzt:"
  ls -1 "$backup_dir"
  echo
  echo "Zurückspielen mit: $0 NAME"
  exit 0
fi
[[ "$name" =~ ^[0-9TZ-]+$ && -d "$backup_dir/$name" ]] || fail "Das Backup $name gibt es nicht."

backup_tool check "$name"

if [[ "${2:-}" != "--ja" ]]; then
  read -r -p "Das ersetzt alle aktuellen Rezepte durch den Stand $name. Weiter? (ja/nein) " answer
  [[ "$answer" == ja ]] || fail "Abgebrochen, nichts wurde geändert."
fi

cd "$project_dir"
docker compose stop app
if ! backup_tool restore "$name"; then
  docker compose up -d --no-build app
  fail "Zurückspielen hat nicht geklappt. Die App läuft wieder mit dem bisherigen Stand."
fi
docker compose up -d --no-build --wait app
echo "Die App läuft wieder."
