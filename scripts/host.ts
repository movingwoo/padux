import { createPublicKey, createHash } from "node:crypto"
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { constants, existsSync, readFileSync } from "node:fs"
import { access, copyFile, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises"
import { basename, join, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { pathToFileURL } from "node:url"
import { allFiles, verify, type Release } from "../src/core/release.ts"
import { newer, productName } from "../src/core/version.ts"
import { downloadArchive, installer, latest, type Published } from "./github.ts"
import { control } from "./control.ts"
import { serverPort } from "./config.ts"
import { configurePassword } from "./password.ts"
import { manage } from "./service.ts"

const pointer = ".local/active"
export function activeSource(root: string) {
  const path = join(root, pointer)
  if (!existsSync(path)) return root
  const id = readFileSync(path, "utf8").trim()
  if (!/^v\d+\.\d+\.\d+-[a-zA-Z0-9]+$/.test(id)) throw Error("활성 호스트 경로 오류")
  return join(root, ".local/releases", id, "padux")
}

function signingKey(root: string) {
  return resolve(root, process.env.PADUX_KEY || ".local/dev.pem")
}

async function manifest(source: string, key: string, minimum: number, now: number) {
  const envelope = JSON.parse(await readFile(join(source, "bundle/updates/stable.json"), "utf8"))
  const pub = createPublicKey(await readFile(key))
    .export({ type: "spki", format: "der" })
    .toString("base64")
  return verify(envelope, pub, minimum, now)
}

// npm can leave a shell and its build tools running after its own exit.
async function stopBuild(pid: number) {
  function send(signal: NodeJS.Signals | 0) {
    try {
      process.kill(-pid, signal)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error
      return false
    }
  }
  if (!send("SIGTERM")) return
  for (let i = 0; i < 20; i++) {
    await delay(50)
    if (!send(0)) return
  }
  send("SIGKILL")
}

async function build(source: string, env: NodeJS.ProcessEnv, stop?: AbortSignal) {
  // Keep the local control socket responsive during an automatic update.
  for (const args of [
    ["ci", "--include=dev"],
    ["run", "build"],
    ["run", "stage"],
  ]) {
    stop?.throwIfAborted()
    const child = spawn("npm", args, { cwd: source, env, stdio: "inherit", detached: !!stop })
    let stopping: Promise<void> | undefined
    const cancel = () => {
      if (child.pid) stopping = stopBuild(child.pid)
    }
    stop?.addEventListener("abort", cancel, { once: true })
    try {
      const [code, signal] = await once(child, "exit")
      if (code !== 0) throw Error("npm " + args.join(" ") + " 실패 · " + (signal || code))
    } finally {
      stop?.removeEventListener("abort", cancel)
      await stopping
    }
  }
}

export function unpack(archive: string, directory: string) {
  // Both macOS bsdtar (ZIP) and Linux tar (tar.gz) list entry types before extraction.
  const list = (flag: string) =>
    execFileSync("tar", [flag, archive], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } })
      .trimEnd()
      .split("\n")
  const names = list("-tf")
  const details = list("-tvf")
  if (
    details.length !== names.length ||
    new Set(names).size !== names.length ||
    names.some(
      (name, i) =>
        !/^padux\/(?:[\w.-]+\/)*[\w.-]*$/.test(name) ||
        name.split("/").some((part) => part === ".." || part === ".") ||
        /^padux\/(?:\.local|\.cache|node_modules|dist|bundle)(?:\/|$)/.test(name) ||
        !/^[-d]/.test(details[i]),
    ) ||
    ![
      "install.sh",
      "package.json",
      "package-lock.json",
      "scripts/host.ts",
      "scripts/serve.ts",
      "scripts/pins.json",
      "scripts/release-version.txt",
    ].every((name) => names.includes("padux/" + name))
  )
    throw Error("설치 파일 구조 오류")
  execFileSync("tar", ["-xf", archive, "-C", directory])
}

type Build = (source: string, env: NodeJS.ProcessEnv, stop?: AbortSignal) => void | Promise<void>

export async function updateHost(
  root: string,
  release: Published,
  request = fetch,
  compile: Build = build,
  stop?: AbortSignal,
) {
  const key = signingKey(root)
  const previous = activeSource(root)
  // Expiration affects new installs. An expired, signed build can still be upgraded.
  const current = await manifest(previous, key, 0, 0)
  if (!newer(release.version, current.version)) return false
  const asset = installer(release)
  const dir = join(root, ".local/releases")
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(join(dir, "v" + release.version + "-"))
  const source = join(staging, "padux")
  try {
    const archive = join(staging, asset.name)
    await writeFile(archive, await downloadArchive(asset, request, stop), { mode: 0o600 })
    stop?.throwIfAborted()
    unpack(archive, staging)
    await rm(archive)
    if ((await readFile(join(source, "scripts/release-version.txt"), "utf8")) !== release.version)
      throw Error("설치 파일 버전 불일치")
    // API 1 supports Argon2id credentials, the control socket and the host commands.
    const pkg = JSON.parse(await readFile(join(source, "package.json"), "utf8"))
    if (pkg.paduxHostApi !== 1)
      throw Error("이 설치 파일은 현재 중계 비밀번호 형식 및 서버 제어 명령과 호환되지 않습니다.")
    await access(join(source, "install.sh"), constants.X_OK)
    const pins = JSON.parse(await readFile(join(source, "scripts/pins.json"), "utf8"))
    const number = Math.max(pins.release, current.number + 1)
    if (!Number.isSafeInteger(number)) throw Error("릴리스 번호 오류")
    const env = buildEnvironment()
    env.PADUX_RELEASE = String(number)
    env.PADUX_KEY = key
    env.PADUX_SUMMARY = productName(release.version)
    delete env.PADUX_EXPIRES
    await cp(join(previous, "bundle"), join(source, "bundle"), { recursive: true })
    await compile(source, env, stop)
    stop?.throwIfAborted()
    await verifyCandidate(source, await manifest(source, key, number, Date.now()), release.version, number)
    stop?.throwIfAborted()
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
      import { runHost } from "./scripts/host.ts"
      import { serve } from "./scripts/serve.ts"
      if (typeof runHost !== "function" || typeof serve !== "function") process.exit(1)
    `,
      ],
      { cwd: source, env, timeout: 15000 },
    )
    const temp = join(staging, "active")
    await writeFile(temp, basename(staging), { mode: 0o600 })
    const lock = join(root, ".local/activate.lock")
    await mkdir(lock)
    try {
      stop?.throwIfAborted()
      if (activeSource(root) !== previous) throw Error("다른 호스트 업데이트가 진행되었습니다.")
      await rename(temp, join(root, pointer))
    } finally {
      await rm(lock, { recursive: true, force: true }).catch(() => console.warn("잠금 해제 실패 · " + lock))
    }
    return true
  } catch (error) {
    await rm(staging, { recursive: true, force: true })
    throw error
  }
}

async function verifyCandidate(source: string, candidate: Release, version: string, number: number) {
  if (candidate.version !== version || candidate.number !== number) throw Error("빌드 버전 불일치")
  for (const file of allFiles(candidate)) {
    const data = await readFile(join(source, "bundle", file.url))
    if (data.length !== file.size || createHash("sha256").update(data).digest("hex") !== file.sha256)
      throw Error("배포 파일 무결성 오류 · " + file.url)
  }
}

function buildEnvironment() {
  const env = { ...process.env }
  delete env.PADUX_GITHUB_TOKEN
  delete env.GITHUB_TOKEN
  delete env.GH_TOKEN
  return env
}

export async function runHost(root: string, args: string[]) {
  process.chdir(root)
  const command = args[0]
  const commands = [
    "--password",
    "--check",
    "--update",
    "--start",
    "--stop",
    "--status",
    "--foreground",
    "--service",
    "--unregister",
  ]
  if (args.length > 1 || (args.length && !commands.includes(command)))
    throw Error("사용법 · ./install.sh [" + commands.join(" | ") + "]")
  if (command === "--password") return configurePassword(true)
  if (["--stop", "--status", "--unregister"].includes(command)) return manage(root, command)
  const before = activeSource(root)
  const installed = existsSync(join(before, "bundle/updates/stable.json"))
  if (command === "--check") {
    const release = await latest()
    const active = installed ? await manifest(before, signingKey(root), 0, 0) : undefined
    console.log("GitHub · " + productName(release.version) + (release.ready ? "" : " · 설치 파일 준비 중"))
    if (active) console.log("호스트 · " + productName(active.version) + " #" + active.number)
    console.log(
      newer(release.version, active?.version) ? "새 릴리스가 있습니다." : "설치된 버전이 최신입니다.",
    )
    return
  }
  if (!installed && (before !== root || command === "--start" || command === "--update"))
    throw Error("먼저 ./install.sh로 설치하세요.")
  if (command !== "--update") {
    serverPort(root)
    if (!command || command === "--service" || !installed) await configurePassword()
    else if (!existsSync(".local/wisp.password"))
      throw Error("중계 비밀번호가 없습니다. ./install.sh로 설정하세요.")
  }
  if (!installed) await build(root, buildEnvironment())
  // Older installers delegate to the active host, but lack the shortcut scripts.
  if ((!command || command === "--service") && before !== root) {
    for (const script of ["start.sh", "stop.sh", "status.sh"]) {
      const dest = join(root, script)
      if (!existsSync(dest)) await copyFile(join(before, script), dest, constants.COPYFILE_EXCL)
    }
  }
  if (!command) {
    console.log(
      "Padux 설치 완료 · 포트 설정은 padux.config.json · 시작은 ./start.sh · 자동 실행 등록은 ./install.sh --service",
    )
    return
  }
  if (command === "--start" || command === "--service") return manage(root, command)
  const owner = command === "--foreground" ? await control() : undefined
  const stop = owner?.signal
  if (command === "--update" || (installed && process.env.PADUX_AUTO_UPDATE === "1")) {
    try {
      const release = await latest(fetch, stop)
      const changed = await updateHost(root, release, fetch, build, stop)
      console.log(
        changed
          ? productName(release.version) +
              (command === "--update" ? " 준비 완료 · 호스트를 다시 시작하세요." : " 적용 완료")
          : "설치된 버전이 최신입니다.",
      )
    } catch (error) {
      if (stop?.aborted) return
      if (command === "--update") throw error
      console.warn("호스트 업데이트 실패 · 기존 설치본으로 시작합니다.", (error as Error).message)
    }
    if (command === "--update" || stop?.aborted) return
  }
  const source = activeSource(root)
  const { serve } = await import(pathToFileURL(join(source, "scripts/serve.ts")).href)
  await serve(root, source, owner)
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, "..")
  const source = activeSource(root)
  const run =
    source === root ? runHost : (await import(pathToFileURL(join(source, "scripts/host.ts")).href)).runHost
  run(root, process.argv.slice(2)).catch((error: Error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
