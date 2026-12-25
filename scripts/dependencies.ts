// Run in a clean checkout. No dependency scripts execute until the lockfile is ready for CI.
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile, copyFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { newer, versionParts } from "../src/core/version.ts"
import pins from "./pins.json" with { type: "json" }

type Upstream = {
  tag_name: string
  draft: boolean
  assets: { name: string; size: number; digest: string; state: string }[]
}

export function runtimeUpgrade(next: string, current: string, time: Record<string, string> = {}) {
  const parse = (value: string) => {
    const match = /^(\d+\.\d+\.\d+)(?:-(\d{6})-[a-f0-9]{7,40})?$/.exec(value)
    if (!match || !versionParts(match[1])) throw Error("지원하지 않는 런타임 버전 · " + value)
    return { version: match[1], build: match[2] || "999999" }
  }
  const a = parse(next),
    b = parse(current)
  if (a.version !== b.version) return newer(a.version, b.version)
  if (a.build !== b.build) return a.build > b.build
  if (next === current) return false
  // Two commits on one day have unordered hashes. Use the registry publish times.
  const delta = Date.parse(time[next]) - Date.parse(time[current])
  if (!Number.isFinite(delta)) throw Error("npm 게시 시각 확인 필요 · " + next)
  return delta > 0
}

export function runtimePins(sdk: string, wland: string, release: Upstream, metadata: Uint8Array) {
  if (release.tag_name !== "v" + sdk || release.draft !== false) throw Error("unkernel 태그 불일치")
  function asset(name: string) {
    const found = release.assets.filter((a) => a.name === name && a.state === "uploaded")
    const file = found[0]
    if (
      found.length !== 1 ||
      !/^sha256:[a-f0-9]{64}$/.test(file.digest) ||
      !Number.isSafeInteger(file.size) ||
      file.size <= 0
    )
      throw Error("릴리스 파일 확인 필요 · " + name)
    return { size: file.size, hash: file.digest.slice(7) }
  }
  const index = asset("distros.json")
  if (metadata.length !== index.size || createHash("sha256").update(metadata).digest("hex") !== index.hash)
    throw Error("distros.json 해시 불일치")
  const { distros } = JSON.parse(new TextDecoder().decode(metadata))
  function image(name: "debian" | "alpine") {
    const file = name + ".erofs"
    const { size, hash } = asset(file)
    const matches = distros.filter((d: { name: string }) => d.name === name)
    const item = matches[0]
    if (
      matches.length !== 1 ||
      item.file !== file ||
      item.sha256 !== hash ||
      item.size !== size ||
      !new RegExp("^" + name + "-[0-9]+(?:\\.[0-9]+)+-[a-f0-9]+$").test(item.image)
    )
      throw Error("이미지 메타데이터 불일치 · " + name)
    return { size, image: hash, distro: item.image as string }
  }
  return {
    ...pins,
    sdk,
    wland,
    kernel: asset("unkernel.wasm").hash,
    ...image("debian"),
    alpine: image("alpine"),
  }
}

async function upstream(sdk: string, wland: string) {
  const tag = "v" + sdk
  const [release, metadata] = await Promise.all([
    fetch("https://api.github.com/repos/pithings/unkernel/releases/tags/" + tag, {
      signal: AbortSignal.timeout(20000),
    }),
    fetch("https://github.com/pithings/unkernel/releases/download/" + tag + "/distros.json", {
      signal: AbortSignal.timeout(20000),
    }),
  ])
  if (!release.ok || !metadata.ok) throw Error("unkernel 릴리스 조회 실패 · " + tag)
  return runtimePins(sdk, wland, await release.json(), new Uint8Array(await metadata.arrayBuffer()))
}

async function refresh() {
  const pkg = JSON.parse(await readFile("package.json", "utf8"))
  for (const name of ["unkernel", "wland"]) {
    const info = JSON.parse(
      execFileSync("npm", ["view", name, "dist-tags.latest", "time", "--json"], { encoding: "utf8" }),
    )
    const version = info["dist-tags.latest"]
    if (runtimeUpgrade(version, pkg.dependencies[name], info.time)) pkg.dependencies[name] = version
  }
  const next = await upstream(pkg.dependencies.unkernel, pkg.dependencies.wland)
  if (
    next.sdk === pins.sdk &&
    (next.kernel !== pins.kernel || next.image !== pins.image || next.alpine.image !== pins.alpine.image)
  )
    throw Error("같은 버전의 릴리스 파일이 변경되었습니다.")
  console.log("unkernel", next.sdk, "wland", next.wland, next.distro, next.alpine.distro)
  const temp = await mkdtemp(join(tmpdir(), "padux-deps-"))
  try {
    const write = (file: string, data: unknown) =>
      writeFile(join(temp, file), JSON.stringify(data, null, 2) + "\n")
    await write("package.json", pkg)
    await write("pins.json", next)
    await copyFile("package-lock.json", join(temp, "package-lock.json"))
    execFileSync("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], {
      cwd: temp,
      stdio: "inherit",
    })
    for (const file of ["package.json", "package-lock.json", "scripts/pins.json"]) {
      const data = await readFile(join(temp, file.split("/").at(-1)!))
      if (data.equals(await readFile(file))) continue
      if (process.argv.includes("--check")) throw Error("업데이트 필요 · " + file)
      await writeFile(file, data)
    }
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}
if (import.meta.main) await refresh()
