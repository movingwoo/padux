export const codex = {
  version: "0.180.0",
  artifact: "codex-package-aarch64-unknown-linux-musl.tar.gz",
  hash: "bb96fb69894e0047233cb116a231cb14048c48245dd3a78cc4133925e5c580d8",
}
export const persistent = `
  test "$(id -u)" -ne 0
  test "$(uname -m)" = aarch64
  mountpoint -q /data
  grep -qx upper=data /run/kw-base
`
const apt = `
  for source in /etc/apt/sources.list.d/debian.sources /etc/apt/sources.list; do
    if test -f "$source"; then
      sudo sed -i 's|http://deb.debian.org/|https://deb.debian.org/|g' "$source"
    fi
  done
`
const dockerCheck = `
  root=$(docker info --format '{{.DockerRootDir}}')
  if test "$root" != /data/distros/debian/docker; then
    echo 'Docker 저장 경로 오류. /data 마운트와 /etc/docker/daemon.json의 data-root를 확인하세요.' >&2
    exit 1
  fi
  docker --version
`
export const programs = {
  apk: {
    label: "Git 설치",
    network: true,
    script: `
    sudo apk add --no-cache git
    git --version
    `,
  },
  apt: {
    label: "Git과 Foot 설치",
    network: true,
    script:
      apt +
      `
    sudo apt-get update
    sudo apt-get install -y git foot
    git --version
    foot --version
  `,
  },
  docker: { label: "Docker 준비", network: true, script: apt + dockerCheck },
  hello: {
    label: "컨테이너 검증",
    network: true,
    script:
      dockerCheck +
      `
    docker run --rm hello-world
    docker volume create padux-check
    docker run --rm --platform linux/arm64 -v "$PWD:/work" -v padux-check:/save busybox:1.37 sh -ec '
      test "$(uname -m)" = aarch64
      temp=$(mktemp /work/.padux-test-XXXXXX)
      echo ok > "$temp"
      cat "$temp" > /save/result
      rm "$temp"'
  `,
  },
  offline: {
    label: "오프라인 볼륨 검증",
    network: false,
    script:
      `
    test -x /usr/bin/docker
  ` +
      dockerCheck +
      `
    docker run --rm --pull=never hello-world
    docker run --rm --pull=never -v padux-check:/save:ro busybox:1.37 grep -qx ok /save/result
  `,
  },
  install: {
    label: "Codex CLI 설치",
    network: true,
    script: `
    if command -v codex >/dev/null; then echo '설치된 Codex 유지'; codex --version; exit; fi
    if test -f /etc/alpine-release && ! test -x /usr/bin/curl; then sudo apk add --no-cache curl; fi
    mkdir -p "$HOME/.local/bin" "$HOME/.local/lib"
    target="$HOME/.local/lib/codex-${codex.version}"
    test ! -e "$target"
    dir=$(mktemp -d "$HOME/.local/lib/.codex-XXXXXX")
    trap 'rm -rf -- "$dir"' EXIT
    curl --proto '=https' --proto-redir '=https' -fSL 'https://github.com/openai/codex/releases/download/rust-v${codex.version}/${codex.artifact}' -o "$dir/package.tgz"
    echo "${codex.hash}  $dir/package.tgz" | sha256sum -c -
    mkdir "$dir/app"
    tar -xzf "$dir/package.tgz" -C "$dir/app"
    test -x "$dir/app/bin/codex-exec-server"
    test -x "$dir/app/codex-resources/bwrap"
    test -x "$dir/app/codex-path/rg"
    "$dir/app/bin/codex" --version | grep -F '${codex.version}'
    mv -T "$dir/app" "$target"
    ln -s "$target/bin/codex" "$HOME/.local/bin/codex"
    codex --version
  `,
  },
  login: { label: "Codex 기기 로그인", network: true, script: "codex login --device-auth" },
  sandbox: {
    label: "샌드박스 검증",
    network: false,
    script: `
    probe=$(mktemp "$HOME/.padux-sandbox-XXXXXX")
    trap 'rm -f -- "$probe"' EXIT
    printf 'protected\\n' > "$probe"
    codex sandbox -- sh -ec '
      test -r .
      if (echo changed > "$1") 2>/dev/null; then
        echo "샌드박스 검사 실패. 프로젝트 밖의 파일을 변경할 수 있습니다." >&2
        exit 1
      fi
    ' padux "$probe"
    grep -qx protected "$probe" 
  `,
  },
} as const
export type Program = keyof typeof programs
export function toolScript(name: Program) {
  return "set -eo pipefail\n" + persistent + programs[name].script + "\nprintf '\\n완료\\n'"
}
