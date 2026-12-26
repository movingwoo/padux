#!/bin/sh
set -eu
CDPATH= cd -- "$(dirname -- "$0")"

if ! command -v npm >/dev/null || ! node -e '
  const [major, minor] = process.versions.node.split(".").map(Number)
  process.exit(major > 24 || (major === 24 && minor >= 12) ? 0 : 1)
'; then
  echo "Node.js 24.12 이상과 npm이 필요합니다. Node.js 26을 권장합니다." >&2
  exit 1
fi

exec node scripts/host.ts "$@"
