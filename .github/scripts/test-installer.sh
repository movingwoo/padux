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
  .gitignore CHANGELOG.md LICENSE README.md docs index.html install.sh \
  package.json package-lock.json playwright.config.ts public relay scripts src tests \
  tsconfig.json vite.config.ts

cd "$(mktemp -d "$RUNNER_TEMP/install.XXXXXXXX")"
case "$archive" in
  *.zip) ditto -x -k "$archive" . ;;
  *.tar.gz) tar -xzf "$archive" ;;
esac
cd padux
test -x install.sh
for path in .local .cache node_modules dist bundle; do
  test ! -e "$path"
done

export HOST=127.0.0.1 PORT=18080
./install.sh &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for _ in {1..300}; do
  kill -0 "$server"
  if [[ -s .local/wisp.password ]] && curl -fsS --max-time 3 "http://$HOST:$PORT/" -o /dev/null; then
    curl -fsS "http://$HOST:$PORT/auth/login" | grep -q 'type="password"'
    test -s .local/dev.pem
    test -s bundle/updates/stable.json
    if [[ -n "$version" ]]; then
      node -e 'const r = require("./bundle/updates/stable.json"); if(JSON.parse(r.payload).version !== process.argv[1]) process.exit(1)' "$version"
    fi
    # Exercise the host updater with this platform's tar implementation.
    node --test tests/updates.test.ts
    exit 0
  fi
  sleep 1
done
echo "Installer did not start the HTTP server and relay within five minutes" >&2
exit 1
