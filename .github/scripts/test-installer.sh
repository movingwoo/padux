#!/usr/bin/env bash
set -euo pipefail

case "$1" in
  padux-macos.zip|padux-linux.tar.gz) ;;
  *) echo "Unexpected installer name" >&2; exit 2 ;;
esac

# Only ship tracked sources from this commit. Each host builds and signs its own bundle.
archive="${RUNNER_TEMP:?}/$1"
version=""
if [[ "${GITHUB_EVENT_NAME:-}" == release ]]; then
  version=$(node --input-type=module -e '
    import {readFileSync} from "node:fs"
    import {releaseVersion} from "./scripts/github.ts"
    const {release} = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"))
    if (!release.prerelease) console.log(releaseVersion(release.name, release.tag_name))
  ')
fi
set --
if [[ -n "$version" ]]; then
  set -- "--add-virtual-file=padux/scripts/release-version.txt:$version"
fi
git archive --prefix=padux/ --output="$archive" "$@" HEAD -- \
  .gitignore CHANGELOG.md LICENSE README.md docs index.html install.sh start.sh stop.sh status.sh \
  package.json package-lock.json playwright.config.ts public relay scripts src tests \
  tsconfig.json vite.config.ts

cd "$(mktemp -d "$RUNNER_TEMP/install.XXXXXXXX")"
case "$archive" in
  *.zip) ditto -x -k "$archive" . ;;
  *.tar.gz) tar -xzf "$archive" ;;
esac
cd padux
for script in install.sh start.sh stop.sh status.sh; do
  test -x "$script"
  sh -n "$script"
done
for path in .local .cache node_modules dist bundle; do
  test ! -e "$path"
done

export HOST=127.0.0.1 PORT=18080
node --input-type=module -e '
  import { randomBytes } from "node:crypto"
  const password = randomBytes(24).toString("base64url")
  process.stdout.write((password + "\n").repeat(2))
' | ./install.sh
test -s .local/dev.pem
test -s bundle/updates/stable.json
test -s .local/wisp.password
node -e 'if (require("./padux.config.json").port !== 8484) process.exit(1)'
node -e 'if (JSON.parse(require("node:fs").readFileSync(".local/wisp.password", "utf8")).algorithm !== "argon2id") process.exit(1)'
./install.sh </dev/null
if [[ -n "$version" ]]; then
  node -e 'const r = require("./bundle/updates/stable.json"); if(JSON.parse(r.payload).version !== process.argv[1]) process.exit(1)' "$version"
fi

stopped() {
  local status=0
  ./status.sh || status=$?
  test "$status" = 3
}

stopped
trap './stop.sh' EXIT
./start.sh
./status.sh
curl -fsS --max-time 3 "http://$HOST:$PORT/" -o /dev/null
curl -fsS "http://$HOST:$PORT/auth/login" | grep -q 'type="password"'
test -s .local/wisp.password
cp .local/wisp.password .local/original.password
./stop.sh
stopped
./start.sh
cmp .local/original.password .local/wisp.password
./stop.sh
trap - EXIT

# Hosted runners may lack a user session. Test the native manager when available.
if systemctl --user show --property=Version >/dev/null 2>&1 || launchctl print "gui/$(id -u)" >/dev/null 2>&1; then
  trap './install.sh --unregister' EXIT
  ./install.sh --service
  ./status.sh
  ./stop.sh
  stopped
  ./start.sh
  curl -fsS --max-time 3 "http://$HOST:$PORT/auth/login" -o /dev/null
  ./install.sh --unregister
  trap - EXIT
  stopped
fi

# Exercise the host updater with this platform's tar implementation.
node --test tests/updates.test.ts tests/service.test.ts
