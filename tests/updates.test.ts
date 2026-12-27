import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash, generateKeyPairSync, sign } from "node:crypto"
import { once } from "node:events"
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test, { type TestContext } from "node:test"
import { pathToFileURL } from "node:url"
import { runtimePins, runtimeUpgrade } from "../scripts/dependencies.ts"
import {
  downloadArchive,
  installer,
  latest,
  published,
  releaseStatus,
  releaseVersion,
} from "../scripts/github.ts"
import { activeSource, updateHost } from "../scripts/host.ts"
import { hashPassword } from "../relay/credentials.ts"
import { paduxServer } from "../scripts/serve.ts"
import { newer, productName } from "../src/core/version.ts"

const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex")
const bytes = Buffer.from("example")
function asset(name: string, data: Uint8Array = bytes, id = 1) {
  return { name, id, state: "uploaded", size: data.length, digest: "sha256:" + sha(data) }
}
function release(version = "0.1.0", data: Uint8Array = bytes) {
  return {
    draft: false,
    prerelease: false,
    name: "Padux v" + version,
    tag_name: "v" + version,
    assets: [asset("padux-linux.tar.gz", data), asset("padux-macos.zip", data, 2)],
  }
}
async function temp(t: TestContext) {
  const path = await mkdtemp(join(tmpdir(), "padux-host-"))
  t.after(() => rm(path, { recursive: true, force: true }))
  return path
}
function env(t: TestContext, name: string, value?: string) {
  const before = process.env[name]
  function set(v?: string) {
    if (v === undefined) delete process.env[name]
    else process.env[name] = v
  }
  set(value)
  t.after(() => set(before))
}

test("stable product versions compare numerically and require matching GitHub titles and tags", () => {
  assert.equal(productName("0.1.0"), "Padux v0.1.0")
  assert.equal(releaseVersion("Padux v0.1.0", "v0.1.0"), "0.1.0")
  assert.equal(newer("0.10.0", "0.9.9"), true)
  assert.equal(newer("0.1.0", "버전 미정"), true)
  assert.equal(newer("0.1.0", "0.1.0"), false)
  assert.equal(newer("0.1.0", "1.0.0"), false)
  const r = release()
  for (const value of [
    { draft: true },
    { prerelease: true },
    { name: "Padux v2.0.0" },
    { tag_name: "v0.1.0-rc.1" },
    { tag_name: "v00.1.0" },
    { assets: [...r.assets, r.assets[0]] },
    { assets: [{ ...r.assets[0], digest: null }] },
  ])
    assert.throws(() => published({ ...r, ...value }))
  const pending = published({ ...r, assets: r.assets.slice(0, 1) })
  assert.equal(pending.ready, false)
  assert.throws(() => installer(pending, "linux"), /준비 중/)
  assert.equal(installer(published(r), "darwin").name, "padux-macos.zip")
  assert.equal(installer(published(r), "linux").name, "padux-linux.tar.gz")
})

test("private release credentials stay on the GitHub API and archive bytes must match its digest", async (t) => {
  env(t, "PADUX_GITHUB_TOKEN", "fixture")
  const info = await latest(async (url, init) => {
    assert.equal(url, "https://api.github.com/repos/movingwoo/padux/releases/latest")
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture")
    assert.equal(init?.redirect, "error")
    return Response.json(release())
  })
  const file = installer(info)
  const url = "https://release-assets.githubusercontent.com/assets/test"
  const result = await downloadArchive(file, async (input, init) => {
    const auth = new Headers(init?.headers).get("Authorization")
    if (String(input) === url) {
      assert.equal(auth, null)
      assert.equal(init?.redirect, "error")
      return new Response(bytes)
    }
    assert.equal(input, "https://api.github.com/repos/movingwoo/padux/releases/assets/" + file.id)
    assert.equal(auth, "Bearer fixture")
    assert.equal(init?.redirect, "manual")
    return Response.redirect(url)
  })
  assert.deepEqual(result, bytes)
  await assert.rejects(
    downloadArchive(file, async () => Response.redirect("https://example.org/a")),
    /주소 오류/,
  )
  await assert.rejects(
    downloadArchive(file, async () => new Response("too long")),
    /크기 초과/,
  )
  await assert.rejects(
    downloadArchive(file, async () => new Response("changed")),
    /SHA-256/,
  )
  await assert.rejects(
    latest(async () => new Response(null, { status: 404 })),
    /정식 릴리스/,
  )
})

test("host exposes cached version information only, with no update command or upstream error details", async (t) => {
  let calls = 0
  const root = await temp(t)
  for (const ok of [true, false]) {
    const status = releaseStatus(async () => {
      calls++
      if (!ok) throw Error("sensitive details")
      return published(release())
    })
    const server = paduxServer(root, hashPassword("12345678"), status).listen(0, "127.0.0.1")
    await once(server, "listening")
    try {
      const addr = server.address()
      assert.ok(addr && typeof addr !== "string")
      const url = "http://127.0.0.1:" + addr.port + "/updates/github.json"
      assert.equal((await fetch(url, { method: "POST" })).status, 405)
      const [a, b] = await Promise.all([fetch(url), fetch(url)])
      assert.equal(a.status, ok ? 200 : 503)
      assert.equal(a.headers.get("cache-control"), "no-store")
      assert.equal(await b.text(), ok ? JSON.stringify({ version: "0.1.0", ready: true }) : "")
    } finally {
      server.close()
    }
  }
  assert.equal(calls, 2)
})

test("runtime updates pin the matching SDK kernel, Debian and Alpine and reject inconsistent metadata", () => {
  const sdk = "0.3.0-261211-8c60aa6"
  assert.ok(runtimeUpgrade(sdk, "0.3.0-261210-8c60aa6"))
  const sameDay = "0.3.0-261211-aaaaaaa"
  const time = { [sameDay]: "2026-12-11T01:00:00Z", [sdk]: "2026-12-11T02:00:00Z" }
  assert.ok(runtimeUpgrade(sdk, sameDay, time))
  assert.equal(runtimeUpgrade(sameDay, sdk, time), false)
  assert.throws(() => runtimeUpgrade(sdk, sameDay), /게시 시각/)
  assert.ok(runtimeUpgrade("0.3.0", sdk))
  assert.equal(runtimeUpgrade(sdk, "0.3.0"), false)
  assert.throws(() => runtimeUpgrade("next", sdk))
  const distros = ["debian", "alpine"].map((name) => ({
    name,
    file: name + ".erofs",
    size: bytes.length,
    sha256: sha(bytes),
    image: name + "-1.2-abc123",
  }))
  const metadata = Buffer.from(JSON.stringify({ distros }))
  const r = {
    tag_name: "v" + sdk,
    draft: false,
    assets: [
      asset("unkernel.wasm"),
      asset("distros.json", metadata),
      asset("alpine.erofs"),
      asset("debian.erofs"),
    ],
  }
  const next = runtimePins(sdk, "0.1.0", r, metadata)
  assert.equal(next.kernel, sha(bytes))
  assert.equal(next.distro, distros[0].image)
  assert.equal(next.alpine.image, distros[1].sha256)
  assert.throws(() => runtimePins("0.4.0", "0.1.0", r, metadata), /태그/)
  assert.throws(() => runtimePins(sdk, "0.1.0", r, bytes), /해시/)
  r.assets[2] = asset("alpine.erofs", Buffer.from("different"))
  assert.throws(() => runtimePins(sdk, "0.1.0", r, metadata), /메타데이터/)
})

// Use Git's real archive format and entry modes, as in the release job.
async function archive(t: TestContext, version: string, variant?: "unsafe" | "legacy") {
  const cwd = await temp(t)
  await mkdir(join(cwd, "scripts"))
  await writeFile(join(cwd, "install.sh"), "#!/bin/sh\n", { mode: 0o755 })
  if (variant === "legacy") await writeFile(join(cwd, "package.json"), '{"type":"module"}')
  else await cp("package.json", join(cwd, "package.json"))
  await writeFile(join(cwd, "package-lock.json"), "{}")
  await writeFile(join(cwd, "scripts/serve.ts"), "export function serve() {}")
  await writeFile(join(cwd, "scripts/host.ts"), "export function runHost() {}")
  await writeFile(join(cwd, "scripts/pins.json"), '{"release":4}')
  if (variant === "unsafe") await symlink("../../outside", join(cwd, "escape"))
  const git = (...args: string[]) => execFileSync("git", args, { cwd })
  git("init", "-q")
  git("add", ".")
  const tree = git("write-tree").toString().trim()
  const format = process.platform === "darwin" ? "zip" : "tar.gz"
  return git(
    "archive",
    "--format=" + format,
    "--prefix=padux/",
    "--add-virtual-file=padux/scripts/release-version.txt:" + version,
    tree,
  )
}

async function signedBundle(root: string, key: string, version: string, number: number) {
  const file = { sha256: sha(bytes), size: bytes.length }
  const files = [
    { ...file, kind: "entry", url: "/releases/" + number + "/index.html" },
    { ...file, kind: "kernel", url: "/assets/kernel.wasm" },
    { ...file, kind: "image", url: "/images/" + file.sha256 + ".erofs" },
  ]
  const payload = JSON.stringify({
    number,
    version,
    summary: productName(version),
    diskFormat: "v1",
    migration: false,
    files,
    components: {
      sdk: "1",
      wland: "1",
      wterm: "1",
      debian: "1",
      react: "1",
      vite: "1",
      tailwind: "1",
      auth: "1",
      wisp: "1",
    },
    expiresAt: new Date(number === 4 ? 1000 : Date.now() + 86400000).toISOString(),
  })
  const signature = sign("sha256", Buffer.from(payload), {
    key: await readFile(key),
    dsaEncoding: "ieee-p1363",
  }).toString("base64")
  for (const f of files) {
    const path = join(root, "bundle", f.url)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, bytes)
  }
  await mkdir(join(root, "bundle/updates"), { recursive: true })
  await writeFile(join(root, "bundle/updates/stable.json"), JSON.stringify({ payload, signature }))
}

async function installation(t: TestContext, version: string) {
  const root = await temp(t)
  const local = join(root, ".local")
  await mkdir(local)
  const key = join(local, "dev.pem")
  const pem = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({
    type: "pkcs8",
    format: "pem",
  })
  await writeFile(key, pem, { mode: 0o600 })
  const credential = JSON.stringify(hashPassword("test password"))
  await writeFile(join(local, "wisp.password"), credential, { mode: 0o600 })
  env(t, "PADUX_KEY")
  env(t, "PADUX_GITHUB_TOKEN", "fixture")
  await signedBundle(root, key, version, 4)
  return { root, local, key, pem, credential }
}

test("unversioned hosts reject installers without hashed credentials and server control", async (t) => {
  const { root, local, credential } = await installation(t, "버전 미정")
  const legacy = await archive(t, "0.1.0", "legacy")
  await assert.rejects(
    updateHost(
      root,
      published(release("0.1.0", legacy)),
      async () => new Response(legacy),
      () => {
        assert.fail("incompatible host reached the build")
      },
    ),
    /호환/,
  )
  assert.equal(activeSource(root), root)
  assert.deepEqual(await readdir(join(local, "releases")), [])
  assert.equal(await readFile(join(local, "wisp.password"), "utf8"), credential)
})

test("slow startup reports pending and stopping reaps the build tree and staging directory", async (t) => {
  const { root, local } = await installation(t, "0.1.0")
  for (const file of [
    "package.json",
    "scripts",
    "src/core",
    "relay",
    "install.sh",
    "start.sh",
    "status.sh",
    "stop.sh",
  ])
    await cp(file, join(root, file), { recursive: true })
  const data = await archive(t, "0.1.1")
  await writeFile(join(root, "archive"), data)
  const mock = join(root, "mock.mjs")
  await writeFile(
    mock,
    `
    import { readFileSync } from "node:fs"
    globalThis.fetch = async (url) => url.endsWith("/latest")
      ? Response.json(${JSON.stringify(release("0.1.1", data))})
      : new Response(readFileSync(new URL("./archive", import.meta.url)))
  `,
  )
  await writeFile(
    join(root, "npm"),
    `#!/bin/sh
    trap 'wait; exit 1' TERM
    sleep 60 &
    echo "$$ $!" > "$HOME/build.pids"
    wait
  `,
    { mode: 0o755 },
  )
  const run = (file: string) =>
    spawnSync(join(root, file), [], {
      encoding: "utf8",
      timeout: 25000,
      env: {
        ...process.env,
        HOME: root,
        XDG_CONFIG_HOME: root,
        PATH: root + ":" + process.env.PATH,
        NODE_OPTIONS: "--import=" + pathToFileURL(mock).href,
        PADUX_AUTO_UPDATE: "1",
      },
    })
  const start = run("start.sh")
  const again = run("start.sh")
  const status = run("status.sh")
  const stop = run("stop.sh")
  const pids = (await readFile(join(root, "build.pids"), "utf8")).trim().split(" ").map(Number)
  assert.equal(pids.length, 2)
  assert.ok(pids.every((pid) => Number.isSafeInteger(pid) && pid > 1))
  try {
    for (const result of [start, again, status]) {
      assert.equal(result.status, 2, result.stdout + result.stderr)
      assert.match(result.stdout, /시작 중/)
    }
    assert.equal(stop.status, 0, stop.stderr)
    for (const pid of pids) assert.throws(() => process.kill(pid, 0), { code: "ESRCH" })
    assert.deepEqual(await readdir(join(local, "releases")), [])
    assert.equal(activeSource(root), root)
    assert.equal(run("status.sh").status, 3)
  } catch (error) {
    for (const pid of pids) {
      try {
        process.kill(pid, "SIGTERM")
      } catch {}
    }
    throw error
  }
})

test("host activation preserves keys and old files, aborts incomplete upgrades and skips downgrades", async (t) => {
  const { root, local, key, pem, credential } = await installation(t, "0.1.0")
  const source = await archive(t, "0.1.1")
  const next = published(release("0.1.1", source))
  const request = async () => new Response(source)
  const build = async (path: string, vars: NodeJS.ProcessEnv) => {
    assert.equal(vars.PADUX_KEY, key)
    assert.equal(vars.PADUX_GITHUB_TOKEN, undefined)
    assert.equal(vars.PADUX_RELEASE, "5")
    await signedBundle(path, key, "0.1.1", 5)
  }
  const unsafe = await archive(t, "0.1.1", "unsafe")
  await assert.rejects(
    updateHost(root, published(release("0.1.1", unsafe)), async () => new Response(unsafe), build),
    /구조 오류/,
  )
  await assert.rejects(
    updateHost(root, next, request, () => {
      throw Error("build failed")
    }),
    /build failed/,
  )
  await assert.rejects(
    updateHost(root, next, request, async (path, vars) => {
      await build(path, vars)
      await writeFile(join(path, "bundle/assets/kernel.wasm"), "damaged")
    }),
    /무결성/,
  )
  await assert.rejects(
    updateHost(root, next, request, async (path, vars) => {
      await build(path, vars)
      const file = join(path, "bundle/updates/stable.json")
      await writeFile(file, (await readFile(file, "utf8")).replace("0.1.1", "0.1.2"))
    }),
    /서명/,
  )
  assert.equal(activeSource(root), root)
  assert.deepEqual(await readdir(join(local, "releases")), [])
  assert.equal(await updateHost(root, next, request, build), true)
  const active = activeSource(root)
  assert.notEqual(active, root)
  assert.deepEqual(await readFile(join(active, "bundle/releases/4/index.html")), bytes)
  assert.deepEqual(await readFile(join(active, "bundle/releases/5/index.html")), bytes)
  assert.deepEqual(await readFile(join(root, "bundle/releases/4/index.html")), bytes)
  assert.equal(await readFile(key, "utf8"), pem)
  assert.equal(await readFile(join(local, "wisp.password"), "utf8"), credential)
  for (const version of ["0.1.0", "0.1.1"])
    assert.equal(
      await updateHost(root, published(release(version)), async () => assert.fail("unexpected download")),
      false,
    )
  await assert.rejects(updateHost(root, published(release("0.1.2", source)), request, build), /버전 불일치/)
  assert.equal(activeSource(root), active)
})
