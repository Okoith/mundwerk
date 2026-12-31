#!/usr/bin/env bash
# Brings the server to the latest state of main once GitHub has tested it.
# Called every few minutes by mundwerk-deploy.timer. Quiet as long as there is nothing new.
#   deploy.sh            normal run
#   deploy.sh --nochmal  also retries a version that failed before, and Whisper
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
image=mundwerk:local
previous=mundwerk:vorher
whisper_previous=mundwerk-whisper:vorher
status_url="${MUNDWERK_STATUS_URL:-https://api.github.com/repos/Okoith/mundwerk/actions/workflows/pruefen.yml/runs}"
# Remembers the version that failed, so it is not tried again every few minutes.
failed_file=/var/lib/mundwerk-deploy/failed
# Read now, the update may replace it.
source "$project_dir/scripts/start.sh"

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

image_id() { docker image inspect -f '{{.Id}}' "$1" 2> /dev/null || true; }

# Only our own image from the update before last. A prune would also hit other apps.
remove_stale() {
  if [[ -n "$1" && "$1" != "$(image_id "$2")" && "$1" != "$(image_id "$3")" ]]; then
    docker image rm "$1" > /dev/null 2>&1 || true
  fi
}

# The app matters more than Whisper. Whatever goes wrong here is only reported.
build_whisper() {
  if ! docker compose build --quiet whisper; then
    echo "Whisper ließ sich nicht bauen, es bleibt beim bisherigen. Noch einmal versuchen mit --nochmal"
  fi
}

check_whisper() {
  if whisper_answers; then return; fi
  docker compose logs --tail 15 whisper || true
  if [[ -n "$(image_id "$whisper_previous")" && "$(image_id "$whisper_previous")" != "$(image_id "$whisper_image")" ]]; then
    docker tag "$whisper_previous" "$whisper_image"
    start_app || true
    if whisper_answers; then
      echo "Der neue Whisper antwortet nicht, der bisherige läuft weiter."
      return
    fi
  fi
  echo "Whisper antwortet nicht. Die App läuft, Aufnahmen warten solange. Siehe docs/betrieb.md, Spracherkennung."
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
    if [[ "${1:-}" == --nochmal ]]; then
      build_whisper
      start_app
      check_whisper
    fi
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

  local stale whisper_stale
  stale="$(image_id "$previous")"
  whisper_stale="$(image_id "$whisper_previous")"
  docker tag "$image" "$previous"
  if [[ -n "$(image_id "$whisper_image")" ]]; then docker tag "$whisper_image" "$whisper_previous"; fi
  git merge --quiet --ff-only origin/main || give_up "git merge hat nicht geklappt. Wurde auf dem Server etwas geändert?"

  if ! MUNDWERK_COMMIT="$(git rev-parse --short=7 HEAD)" docker compose build --quiet app; then
    git reset --quiet --keep "$old"
    docker tag "$previous" "$image"
    give_up "Bauen von ${new:0:7} hat nicht geklappt. Die App läuft unverändert mit ${old:0:7}."
  fi

  build_whisper

  if ! start_app; then
    docker compose logs --tail 30 app || true
    git reset --quiet --keep "$old"
    docker tag "$previous" "$image"
    if [[ -n "$(image_id "$whisper_previous")" ]]; then docker tag "$whisper_previous" "$whisper_image"; fi
    if start_app; then
      give_up "${new:0:7} startet nicht. Die App läuft wieder mit ${old:0:7}."
    fi
    give_up "Weder ${new:0:7} noch ${old:0:7} startet. Bitte nachsehen, siehe docs/betrieb.md, Zurückspielen."
  fi

  rm -f "$failed_file"
  check_whisper
  remove_stale "$stale" "$previous" "$image"
  remove_stale "$whisper_stale" "$whisper_previous" "$whisper_image"
  echo "Fertig: Die App läuft mit ${new:0:7}."
}

main "$@"
exit
