#!/usr/bin/env bash
# Builds, tests and deploys to hexodus.celox.io. Usage: deploy/deploy.sh [setup|nginx]
#   setup: first time — user, systemd unit, nginx vHost (DNS and certificate come from the wildcard *.celox.io)
# Deploys only a clean main that equals origin/main. A restart ends running online games (rooms live in memory).
set -euo pipefail
cd "$(dirname "$0")/.."
HOST=root@69.62.121.168
DIR=/opt/hexodus
URL=https://hexodus.celox.io/
MODE=${1:-}
# Never touch nginx while certbot runs: its checkpoint and restore can leave nginx failed with an orphan master.
CERTBOT_GUARD="if pgrep -x certbot >/dev/null; then echo 'certbot is running, try again later' >&2; exit 1; fi"
remote() { echo "+ ssh $*" >&2; ssh "$HOST" "$@"; }

[[ -z "$(git status --porcelain)" ]] || { echo "Working tree not clean." >&2; exit 1; }
[[ "$(git rev-parse --abbrev-ref HEAD)" == main ]] || { echo "Not on main." >&2; exit 1; }
git fetch --quiet origin main
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || { echo "main differs from origin/main." >&2; exit 1; }

npm run -s typecheck & T=$!
npm test & V=$!
wait $T; wait $V
npm run build
npm run build:server

if [[ "$MODE" == setup ]]; then
  remote "$CERTBOT_GUARD; if ! systemctl is-active -q hexodus && ss -tlnp | grep -q ':4289 '; then echo 'port 4289 is taken' >&2; exit 1; fi"
  remote "id hexodus >/dev/null 2>&1 || useradd --system --home $DIR --shell /usr/sbin/nologin hexodus; mkdir -p $DIR/dist/assets"
  scp -q deploy/hexodus.service "$HOST:/etc/systemd/system/hexodus.service"
  remote "systemctl daemon-reload && systemctl enable hexodus"
fi

# Dependencies into a staging folder, swapped in just before the restart.
remote "rm -rf $DIR/.next && mkdir -p $DIR/.next"
rsync -az package.json package-lock.json "$HOST:$DIR/.next/"
remote "cd $DIR/.next && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null"

# Order: new bundles (old ones stay for open tabs), then the server, then the pages that need both.
rsync -az --delay-updates dist/assets/ "$HOST:$DIR/dist/assets/"
LIST=$(mktemp); trap 'rm -f "$LIST"' EXIT
(cd dist/assets && find . -type f | sed 's|^\./||' | LC_ALL=C sort) > "$LIST"
scp -q "$LIST" "$HOST:$DIR/assets.new"
rsync -az --delete-after --delay-updates dist-server "$HOST:$DIR/"
remote "cd $DIR && rm -rf node_modules && mv .next/node_modules node_modules && mv .next/package*.json . && rm -rf .next && chown -R root:hexodus $DIR && chmod -R u=rwX,g=rX,o= $DIR && systemctl restart hexodus"
remote "for i in \$(seq 1 20); do curl -fsS -o /dev/null 'http://127.0.0.1:4289/assets/$(head -n1 "$LIST")' && exit 0; sleep 0.5; done; journalctl -u hexodus -n 30 --no-pager; exit 1"
rsync -az --delete-after --delay-updates --exclude=/assets/ dist/ "$HOST:$DIR/dist/"
remote "chown -R root:hexodus $DIR/dist && chmod -R u=rwX,g=rX,o= $DIR/dist"
remote "bash -s -- $DIR" < deploy/prune-assets.sh

if [[ "$MODE" == setup || "$MODE" == nginx ]]; then
  scp -q deploy/hexodus.celox.io.conf "$HOST:/etc/nginx/sites-available/hexodus.celox.io"
  remote "$CERTBOT_GUARD; ln -sf /etc/nginx/sites-available/hexodus.celox.io /etc/nginx/sites-enabled/hexodus.celox.io && { nginx -t || { rm -f /etc/nginx/sites-enabled/hexodus.celox.io; exit 1; }; } && systemctl reload nginx"
  sleep 3
fi
for p in "" og.jpg impressum.html datenschutz.html; do curl -fsS -o /dev/null -w "$URL$p %{http_code}\n" "$URL$p"; done
