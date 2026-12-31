#!/usr/bin/env bash
# Runs the real image through start, migration, backup and restore. Needs root and a
# built image. Works on a throwaway copy with its own port and project name, so it
# cannot touch an installation on the same machine.
set -euo pipefail

source_dir="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
port=3901
export COMPOSE_PROJECT_NAME=mundwerk-test

cleanup() {
  status=$?
  cd "$work"
  if [[ $status -ne 0 ]]; then docker compose logs --tail 50 || true; fi
  docker compose down --timeout 5 > /dev/null 2>&1 || true
  cd /
  rm -rf -- "${work:?}"
  exit $status
}
trap cleanup EXIT

step() { echo "== $*"; }
expect() {
  [[ "$2" == "$3" ]] || { echo "FAILED: $1: expected '$3', got '$2'" >&2; exit 1; }
  echo "ok: $1"
}
health() { curl -s -o /dev/null -w '%{http_code}' --noproxy '*' "http://127.0.0.1:$port/api/health"; }
sql() {
  docker compose exec -T app node -e '
    const db = new (require("better-sqlite3"))("/data/mundwerk.db");
    const statement = db.prepare(process.argv[1]);
    console.log(statement.reader ? statement.pluck().all().join(",") : statement.run().changes);
  ' "$1"
}

cp -r "$source_dir/scripts" "$work/"
sed "s/127.0.0.1:3001:3001/127.0.0.1:$port:3001/" "$source_dir/docker-compose.yml" > "$work/docker-compose.yml"
printf 'MUNDWERK_BACKUP_DIR=%s\n' "$work/backups" > "$work/.env"
cp -r "$source_dir/server/migrations" "$work/migrations"
real="$(find "$work/migrations" -name '*.sql' -printf '%f\n' | sort | paste -sd, -)"
# Test migrations continue the numbering of the real ones.
number() { printf '%03d' "$(($(find "$work/migrations" -name '*.sql' | wc -l) + 1))"; }
cat > "$work/docker-compose.override.yml" << 'YAML'
services:
  app:
    volumes:
      - ./migrations:/app/server/migrations:ro
YAML
chmod 755 "$work"
cd "$work"

step "Version in the app"
version="$(docker run --rm mundwerk:local node -p 'require("./package.json").version')"
wanted="$version${MUNDWERK_COMMIT:+ ($MUNDWERK_COMMIT)}"
shown="$(docker run --rm mundwerk:local grep -rohF -m 1 -- "$wanted" client/dist/assets | head -n 1)"
expect "number and commit" "$shown" "$wanted"

step "Missing data folder"
if docker compose up -d --no-build app > /dev/null 2>&1; then expect "start is refused" started refused; fi
[[ ! -e data ]] || expect "Docker did not create the folder" created missing
echo "ok: start is refused"

step "Database from step 1.1, which had no tables"
install -d -o 1000 -g 1000 data
docker run --rm --user 1000:1000 -v "$work/data:/data" mundwerk:local node -e '
  import("/app/server/src/db.ts").then(({ openDatabase }) => openDatabase("/data", "/tmp").db.close());'
docker compose up -d --no-build --wait app
expect "health" "$(health)" 200
expect "runs as uid 1000" "$(docker compose exec -T app id -u)" 1000
expect "listens on loopback only" "$(docker compose port app 3001)" "127.0.0.1:$port"
expect "accounts were added" "$(sql 'SELECT group_concat(name) FROM schema_migrations')" "$real"
expect "starts without an admin" "$(sql 'SELECT count(*) FROM users')" 0

step "First admin"
start_password="$(docker compose exec -T app node server/src/admin-cli.ts <<< Testchefin | sed -n 's/^Startpasswort: //p')"
login() {
  curl -s -o /dev/null -w '%{http_code}' --noproxy '*' "http://127.0.0.1:$port/api/login" \
    -H "Origin: ${2:-https://mundwerk.okoith.de}" -H "X-Forwarded-For: 192.0.2.$((RANDOM % 250))" \
    --json "{\"name\":\"Testchefin\",\"password\":\"$1\"}"
}
expect "login with the start password" "$(login "$start_password")" 200
expect "foreign origin is refused" "$(login "$start_password" https://example.com)" 403
# Each check takes 128 MB. Ten at once and the script beside them must fit the limit.
for _ in $(seq 10); do login "$start_password" > /dev/null & done
docker compose exec -T app node server/src/admin-cli.ts <<< Testchefin > /dev/null
wait
expect "survives many logins at once" "$(docker inspect -f '{{.State.OOMKilled}} {{.RestartCount}}' "$(docker compose ps -q app)")" "false 0"
expect "health" "$(health)" 200
if docker compose logs app | grep -q -e "$start_password" -e Testchefin; then expect "log" "contains secrets" clean; fi
echo "ok: neither name nor password in the log"

step "Photos"
start_password="$(docker compose exec -T app node server/src/admin-cli.ts <<< Testchefin | sed -n 's/^Startpasswort: //p')"
# The cookie is only meant for HTTPS, so curl gets it by hand.
call() {
  curl -s --noproxy '*' -H "Origin: https://mundwerk.okoith.de" -H "X-Forwarded-For: 198.51.100.1" -H "Cookie: ${cookie:-}" "$@"
}
session() { call -D - -o /dev/null "$@" | sed -n 's/^[Ss]et-[Cc]ookie: \([^;]*\).*/\1/p' | tail -n 1; }
app="http://127.0.0.1:$port"
cookie="$(session "$app/api/login" --json "{\"name\":\"Testchefin\",\"password\":\"$start_password\"}")"
cookie="$(session "$app/api/password" --json '{"password":"testchefin-kocht"}')"
# As large as from an iPhone, and progressive, which takes the most memory.
mkdir -m 777 photos
docker run --rm -v "$work/photos:/photos" mundwerk:local node -e '
  const noise = { type: "gaussian", mean: 128, sigma: 25 };
  require("sharp")({ create: { width: 8064, height: 6048, channels: 3, background: "white", noise } })
    .jpeg({ quality: 60, progressive: true }).toFile("/photos/large.jpg");'
upload() { call "$app/api/images" -H "Content-Type: application/octet-stream" --data-binary @photos/large.jpg | sed -n 's/.*"id":"\([^"]*\)".*/\1/p'; }
for number in $(seq 8); do upload > "photos/$number" & done
for _ in $(seq 3); do login testchefin-kocht > /dev/null & done
wait
photo="$(cat photos/1)"
expect "eight photos with 48 megapixels" "$(find photos -name '[1-8]' -size +0 | wc -l)" 8
expect "survives them beside logins" "$(docker inspect -f '{{.State.OOMKilled}} {{.RestartCount}}' "$(docker compose ps -q app)")" "false 0"
echo "ok: the server itself needed at most $(docker compose exec -T app sh -c 'cat /proc/[0-9]*/status' | sed -n 's/^VmHWM:[^0-9]*\([0-9]*\)[0-9]\{3\} kB/\1/p' | sort -n | tail -n 1) MB"
media() { call -o "${2:-/dev/null}" -w '%{http_code}' "$app/media/$1"; }
recipe="11111111-1111-4111-8111-111111111111"
expect "recipe with a photo" "$(call -o /dev/null -w '%{http_code}' -X PUT "$app/api/recipes/$recipe" --json "{\"baseVersion\":null,\"recipe\":{
  \"title\":\"Mondsuppe\",\"description\":\"\",\"minutes\":null,\"basePortions\":4,\"tags\":[],\"coverImageId\":\"$photo\",\"ingredients\":[],\"steps\":[]}}")" 200
expect "photo for people with an account" "$(media "$photo.webp" photos/before.webp)" 200
expect "photo without a login" "$(cookie='' media "$photo.webp")" 401

step "Claude"
status() { curl -s -o /dev/null -w '%{http_code} %{content_type}' --noproxy '*' "$@"; }
key="$(call "$app/api/mcp-keys" --json '{"name":"Test"}' | sed -n 's/.*"key":"\([^"]*\)".*/\1/p')"
mcp() {
  status "$app/mcp" -H "$1" -H "Accept: application/json, text/event-stream" --json '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | cut -d ' ' -f 1
}
expect "the key opens the endpoint" "$(mcp "Authorization: Bearer $key")" 200
expect "the cookie does not" "$(mcp "Cookie: $cookie")" 401
expect "no login with OAuth is announced" "$(status "$app/.well-known/oauth-protected-resource")" "404 application/json; charset=utf-8"
if docker compose logs app | grep -q -e "$key"; then expect "log" "contains the key" clean; fi

step "Existing database"
echo "CREATE TABLE pots (name TEXT NOT NULL);" > "migrations/$(number)-pots.sql"
docker compose restart app && docker compose up -d --no-build --wait app
sql "INSERT INTO pots VALUES ('Suppentopf')" > /dev/null
echo "ALTER TABLE pots ADD COLUMN lid TEXT NOT NULL DEFAULT 'Glas';" > "migrations/$(number)-lids.sql"
docker compose restart app && docker compose up -d --no-build --wait app
expect "both migrations applied once" "$(sql "SELECT substr(name, 5) FROM schema_migrations WHERE name LIKE '%pots%' OR name LIKE '%lids%'")" "pots.sql,lids.sql"
expect "data survived" "$(sql "SELECT name || ' ' || lid FROM pots")" "Suppentopf Glas"

step "Backup while running"
scripts/backup.sh
first="$(ls backups)"
expect "app still healthy" "$(health)" 200

step "Backup after a crash, with the app stopped"
sql "INSERT INTO pots VALUES ('Bratpfanne', 'Holz')" > /dev/null
later="$(upload)"
expect "another photo" "$(media "$later.webp")" 200
docker compose kill app
sleep 1
scripts/backup.sh
second="$(ls backups | tail -n 1)"
expect "app is still stopped" "$(docker compose ps -q app)" ""

step "Restore the first backup"
rm -r data/images
scripts/restore.sh "$first" --ja
expect "health" "$(health)" 200
expect "old data is back" "$(sql 'SELECT name FROM pots')" "Suppentopf"
expect "old photo is back" "$(media "$photo.webp" photos/after.webp)" 200
expect "in both sizes" "$(media "$photo-klein.webp")" 200
expect "it is the same" "$(cmp photos/before.webp photos/after.webp && echo same)" same
expect "it still belongs to its recipe" "$(sql "SELECT cover_image_id FROM recipes")" "$photo"
expect "the later photo is gone" "$(media "$later.webp")" 404

step "Restore the second backup"
scripts/restore.sh "$second" --ja
expect "later photo is back" "$(media "$later.webp")" 200
expect "newer data is back" "$(sql 'SELECT name FROM pots')" "Suppentopf,Bratpfanne"
expect "writing works" "$(sql "INSERT INTO pots VALUES ('Wok', 'Glas')")" 1

step "Damaged backup"
truncate -s 5000 "backups/$first/mundwerk.db"
if scripts/restore.sh "$first" --ja; then expect "damaged backup" restored refused; fi
expect "app untouched" "$(sql 'SELECT count(*) FROM pots')" 3

echo "All container checks passed."
