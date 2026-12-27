import {
  FsError,
  type Fs,
  type FsAttr,
  type FsOpenFlags,
  type FsDirEntry,
  type KernelHandle,
} from "unkernel/web"

export const projectRoot = "/home/user/Projects"
export const mountAt = "/mnt/ipad"
export function relative(path: string, leaf = false) {
  const parts = path.split("/")
  if (
    !path ||
    /^[a-z]:/i.test(path) ||
    /[\\\x00-\x1F\x7F]/.test(path) ||
    parts.some((p) => p === "" || p === "." || p === ".." || new TextEncoder().encode(p).length > 255) ||
    (leaf && parts.length > 1)
  )
    throw Error("잘못된 경로 · " + path)
  return path.normalize("NFC")
}
type Entry = { file: File } | { children: FsDirEntry[] }
export class Selection implements Fs {
  entries = new Map<string, Entry>()
  count = 0
  size = 0
  folder = ""
  paths: string[] = []
  onError: (message: string) => void
  constructor(files: File[], onError: (message: string) => void = () => {}) {
    if (!files.length) throw Error("파일이 없습니다.")
    this.onError = onError
    this.entries.set("/", { children: [] })
    for (const file of files) {
      const rel = relative(file.webkitRelativePath || relative(file.name, true))
      const parts = rel.split("/")
      let current = "/"
      for (const [index, part] of parts.entries()) {
        const parent = this.entries.get(current)!
        if (!("children" in parent)) throw Error("파일과 폴더 이름 충돌 · " + rel)
        current = (current === "/" ? "" : current) + "/" + part
        const leaf = index === parts.length - 1
        if (this.entries.has(current)) {
          if (leaf) throw Error("중복 경로 · " + rel)
        } else {
          this.entries.set(current, leaf ? { file } : { children: [] })
          parent.children.push({ name: part, type: leaf ? "file" : "dir" })
        }
      }
      this.paths.push(rel)
      this.count++
      this.size += file.size
    }
    const root = this.readdir("/")
    this.folder = root.length === 1 && root[0].type === "dir" ? root[0].name : ""
  }
  entry(path: string) {
    const e = this.entries.get(path)
    if (!e) throw new FsError("ENOENT")
    return e
  }
  getattr(path: string): FsAttr {
    const e = this.entry(path)
    return "file" in e
      ? { type: "file", mode: 0o444, size: e.file.size, mtimeMs: e.file.lastModified }
      : { type: "dir", mode: 0o555 }
  }
  readdir(path: string) {
    const e = this.entry(path)
    if (!("children" in e)) throw new FsError("ENOTDIR")
    return e.children
  }
  open(path: string, flags: FsOpenFlags) {
    if (flags.write || flags.append || flags.truncate) throw new FsError("EROFS")
    const e = this.entry(path)
    if (!("file" in e)) throw new FsError("EISDIR")
    return {
      read: async (offset: number, length: number) => {
        if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 0)
          throw new FsError("EINVAL")
        if (!this.entries.has(path)) throw new FsError("ENOENT")
        try {
          const data = new Uint8Array(await e.file.slice(offset, offset + length).arrayBuffer())
          if (data.length !== Math.min(length, Math.max(0, e.file.size - offset))) throw Error()
          return data
        } catch {
          const message = "파일을 읽을 수 없습니다. 다시 선택하세요 · " + mountAt + path
          this.onError(message)
          throw new FsError("EIO", message)
        }
      },
    }
  }
  close() {
    this.entries.clear()
    this.paths = []
  }
}
export async function command(
  vm: KernelHandle,
  file: string,
  args: string[] = [],
  timeout = 60000,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const deadline = AbortSignal.timeout(timeout)
  const r = await vm.exec(file, args, {
    timeout,
    signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
    env: { LANG: "C.UTF-8" },
  })
  signal?.throwIfAborted()
  if (r.exitCode !== 0) throw Error(r.stderr.trim().slice(-500) || file + " 실행 실패")
  return r.stdout.trimEnd()
}
export async function nextName(vm: KernelHandle, base: string) {
  return command(vm, "sh", [
    "-ec",
    `
    cd "$HOME/Projects"
    candidate=$1
    i=1
    while [ -e "$candidate" ] || [ -L "$candidate" ]; do
      i=$((i+1))
      candidate="$1-$i"
    done
    printf '%s' "$candidate"
  `,
    "padux",
    relative(base, true),
  ])
}
export async function copyProject(vm: KernelHandle, fs: Selection, name: string, signal?: AbortSignal) {
  const dest = projectRoot + "/" + relative(name, true)
  const source = mountAt + (fs.folder ? "/" + fs.folder : "")
  const staging = projectRoot + "/.padux-import-" + crypto.randomUUID()
  await command(
    vm,
    "sh",
    [
      "-ec",
      `
    test "$(realpath "$HOME/Projects")" = "$HOME/Projects"
    mountpoint -q /mnt/ipad
    test ! -e "$2"
    test ! -L "$2"
    mkdir -m 700 -- "$1"
  `,
      "padux",
      staging,
      dest,
    ],
    60000,
    signal,
  )
  try {
    // Send cancellation to the copying process itself, including during a large read.
    await command(vm, "cp", ["-R", "--", source + "/.", staging + "/"], 600000, signal)
    await command(vm, "chmod", ["-R", "u+rwX", "--", staging], 600000, signal)
    // Both BusyBox and GNU mv -n can succeed without moving if the name was taken during the copy.
    await command(
      vm,
      "sh",
      ["-ec", 'mv -nT -- "$1" "$2"; test ! -e "$1"', "padux", staging, dest],
      60000,
      signal,
    )
    return dest
  } catch (error) {
    // Partial directories may still have the source's read-only permissions. Respect the disk write barrier.
    await command(
      vm,
      "sh",
      ["-c", 'chmod -R u+rwX -- "$1"; rm -r -- "$1"', "padux", staging],
      600000,
      signal,
    ).catch(() => {})
    throw error
  }
}

export const sensitive = (path: string) =>
  /(^|\/)(\.env($|\.)|\.git(\/|$)|\.ssh(\/|$)|\.codex(\/|$)|\.npmrc$|\.netrc$|\.aws(\/|$)|id_(rsa|ed25519)|credentials|auth\.json$)|\.(pem|key|p12)$/i.test(
    path,
  )
export async function exportProject(vm: KernelHandle, input: string) {
  const path = relative(input)
  const abs = projectRoot + "/" + path
  if ((await command(vm, "realpath", [abs])) !== abs)
    throw Error("심볼릭 링크 대신 실제 프로젝트 경로를 선택하세요.")
  const dir = (await vm.exec("test", ["-d", abs])).exitCode === 0
  if (!dir && (await vm.exec("test", ["-f", abs])).exitCode !== 0)
    throw Error("일반 파일이나 폴더를 선택하세요.")
  const list = dir
    ? (await command(vm, "find", [abs, "-xdev", "-type", "f", "-print0"]))
        .split("\0")
        .filter(Boolean)
        .map((p) => p.slice(projectRoot.length + 1))
    : [path]
  const alpine = vm.distro?.distro === "alpine"
  if (dir && alpine) {
    // BusyBox tar lacks --one-file-system. Never export a mounted subtree by accident.
    const mounts = await command(vm, "cat", ["/proc/self/mountinfo"])
    for (const line of mounts.split("\n")) {
      const target = line
        .split(" ")[4]
        ?.replace(/\\([0-7]{3})/g, (_, n: string) => String.fromCharCode(parseInt(n, 8)))
      if (target === abs || target?.startsWith(abs + "/"))
        throw Error("마운트된 하위 폴더를 해제한 뒤 내보내세요.")
    }
  }
  const proc = await vm.spawn(
    dir ? "tar" : "cat",
    dir ? [...(alpine ? [] : ["--one-file-system"]), "-C", projectRoot, "-cf", "-", "--", path] : ["--", abs],
    { pty: false },
  )
  await proc.stdin.close()
  const [data, err, status] = await Promise.all([
    new Response(proc.stdout).blob(),
    new Response(proc.stderr).text(),
    proc.ended,
  ])
  if (status.type !== "exit" || status.code !== 0) throw Error(err.slice(-500) || "내보내기 실패")
  const name = path.split("/").at(-1)! + (dir ? ".tar" : "")
  return {
    file: new File([data], name, { type: dir ? "application/x-tar" : "application/octet-stream" }),
    list,
    warning: list.some(sensitive),
  }
}
