#!/usr/bin/env bash
# Brings the server to the latest state of main once GitHub has tested it.
# Called every few minutes by mundwerk-deploy.timer. Quiet as long as there is nothing new.
#   deploy.sh            normal run
#   deploy.sh --nochmal  also retries a version that failed before
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
image=mundwerk:local
previous=mundwerk:vorher
status_url="${MUNDWERK_STATUS_URL:-https://api.github.com/repos/Okoith/mundwerk/actions/workflows/pruefen.yml/runs}"
# Remembers the version that failed, so it is not tried again every few minutes.
failed_file=/var/lib/mundwerk-deploy/failed

fail() {
  echo "Fehler: $*" >&2
  exit 1
}

# Result of the GitHub checks for one commit: success, failure, cancelled ... or pending.
check_result() {
  local runs
  runs="$(curl -fsS --max-time 20 -H 'Accept: application/vnd.github+json' \
    "$status_url?event=push&branch=main&per_page=1&head_sha=$1")" || return
  docker run --rm -i --network none --memory 128m "$image" node -e '
    const { workflow_runs: [run] } = JSON.parse(require("fs").readFileSync(0, "utf8"));
    console.log(run?.status === "completed" ? run.conclusion : "pending");' <<< "$runs"
}

give_up() {
  echo "$new" > "$failed_file"
  fail "$*"
}

# In a function, because the update replaces this file while it is running.
main() {
  [[ $EUID -eq 0 ]] || fail "Bitte als root ausführen."
  exec 8> /run/lock/mundwerk-deploy.lock
  flock -n 8 || fail "Es läuft schon eine Aktualisierung."
  install -d -m 755 "$(dirname "$failed_file")"
  cd "$project_dir"

  # Someone went back to an older version by hand. Leave it alone.
  if [[ "$(git symbolic-ref --quiet --short HEAD || true)" != main ]]; then
    if [[ -t 1 ]]; then echo "Pausiert: Der Server steht nicht auf dem Zweig main."; fi
    return
  fi

  if [[ "${1:-}" == --nochmal ]]; then rm -f "$failed_file"; fi
  git fetch --quiet origin main
  old="$(git rev-parse HEAD)"
  new="$(git rev-parse origin/main)"
  if [[ "$old" == "$new" ]]; then
    if [[ -t 1 ]]; then echo "Schon aktuell: ${old:0:7}"; fi
    return
  fi
  if [[ "$(cat "$failed_file" 2> /dev/null || true)" == "$new" ]]; then
    if [[ -t 1 ]]; then echo "${new:0:7} ist schon einmal gescheitert. Noch einmal versuchen mit --nochmal"; fi
    return
  fi

  local result
  result="$(check_result "$new")" || fail "Das Prüfergebnis von GitHub ist nicht abrufbar. Nächster Versuch folgt."
  if [[ "$result" == pending ]]; then
    if [[ -t 1 ]]; then echo "GitHub prüft ${new:0:7} noch."; fi
    return
  fi
  [[ "$result" == success ]] || give_up "GitHub-Prüfung für ${new:0:7} nicht bestanden ($result). Es bleibt bei ${old:0:7}."

  echo "Aktualisiere von ${old:0:7} auf ${new:0:7}"
  scripts/backup.sh || fail "Ohne Backup keine Aktualisierung. Nächster Versuch folgt."

  local stale
  stale="$(docker image inspect -f '{{.Id}}' "$previous" 2> /dev/null || true)"
  docker tag "$image" "$previous"
  git merge --quiet --ff-only origin/main || give_up "git merge hat nicht geklappt. Wurde auf dem Server etwas geändert?"

  if ! MUNDWERK_COMMIT="$(git rev-parse --short=7 HEAD)" docker compose build --quiet; then
    git reset --quiet --keep "$old"
    docker tag "$previous" "$image"
    give_up "Bauen von ${new:0:7} hat nicht geklappt. Die App läuft unverändert mit ${old:0:7}."
  fi

  if ! docker compose up -d --no-build --wait app; then
    docker compose logs --tail 30 app || true
    git reset --quiet --keep "$old"
    docker tag "$previous" "$image"
    if docker compose up -d --no-build --wait app; then
      give_up "${new:0:7} startet nicht. Die App läuft wieder mit ${old:0:7}."
    fi
    give_up "Weder ${new:0:7} noch ${old:0:7} startet. Bitte nachsehen, siehe docs/betrieb.md, Zurückspielen."
  fi

  rm -f "$failed_file"
  # Only our own image from the update before last. A prune would also hit other apps.
  if [[ -n "$stale" && "$stale" != "$(docker image inspect -f '{{.Id}}' "$previous")" ]]; then
    docker image rm "$stale" > /dev/null 2>&1 || true
  fi
  echo "Fertig: Die App läuft mit ${new:0:7}."
}

main "$@"
exit
