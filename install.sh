#!/bin/sh
set -eu
CDPATH= cd -- "$(dirname -- "$0")"

if [ "$#" -ne 0 ]; then
  echo "사용법 · ./install.sh" >&2
  exit 2
fi

if ! command -v npm >/dev/null || ! node -e '
  const [major, minor] = process.versions.node.split(".").map(Number)
  process.exit(major > 24 || (major === 24 && minor >= 12) ? 0 : 1)
'; then
  echo "Node.js 24.12 이상과 npm이 필요합니다. Node.js 26을 권장합니다." >&2
  exit 1
fi

npm ci --include=dev
npm run build
npm run stage
exec node scripts/serve.ts
