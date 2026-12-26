import test from "node:test"
import assert from "node:assert/strict"
import { createHash, generateKeyPairSync, sign } from "node:crypto"
import "fake-indexeddb/auto"
import { diskResponse, intercept } from "../src/core/http.ts"
import {
  filesFor,
  imageFor,
  needsCopy,
  validate,
  verify,
  compatible,
  type Release,
} from "../src/core/release.ts"
import { space, verifyFile } from "../src/core/install.ts"
import { allocation, slotFor, distroOf, readState, change, switchSlot } from "../src/core/state.ts"
import { connection, logout, session, SessionError } from "../src/core/auth.ts"
import { copyProject, relative, Selection, sensitive } from "../src/guest/files.ts"
import type { KernelHandle } from "unkernel/web"
import { kernelResources, validateResources } from "../src/core/resources.ts"
import { parseUsage } from "../src/guest/usage.ts"
import { initial, layout, visible } from "../src/ui/layout.ts"

const sha256 = "a".repeat(64)
const item = { size: 7, sha256 }
const release: Release = {
  number: 3,
  version: "버전 미정",
  expiresAt: "2030-01-01T00:00:00Z",
  summary: "개선",
  diskFormat: "v1",
  migration: false,
  components: {
    sdk: "old",
    debian: "old",
    wterm: "a",
    wland: "a",
    auth: "1",
    wisp: "1",
    react: "19",
    vite: "8",
    tailwind: "4",
  },
  files: [
    { ...item, kind: "entry", url: "/releases/3/index.html" },
    { ...item, kind: "kernel", url: "/assets/linux.wasm" },
    { ...item, kind: "image", url: "/images/" + sha256 + ".erofs" },
  ],
}

test("signed metadata fails closed on tampering, expiration, downgrade, URL reuse and unknown migrations", async () => {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  const pub = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64")
  const payload = JSON.stringify(release)
  const env = {
    payload,
    signature: sign("sha256", Buffer.from(payload), {
      key: pair.privateKey,
      dsaEncoding: "ieee-p1363",
    }).toString("base64"),
  }
  assert.deepEqual(await verify(env, pub, 3, 1000), release)
  await assert.rejects(verify({ ...env, payload: payload + " " }, pub, 1, 1000), /서명/)
  await assert.rejects(verify(env, pub, 4, 1000), /이전/)
  await assert.rejects(verify(env, pub, 1, Date.parse(release.expiresAt)), /만료/)
  for (const url of [
    "/auth/session",
    "/assets/../priv",
    "/assets/%2E%2E",
    "//host/assets/foo",
    "https://example.com",
    "/releases/3/index.html",
  ])
    assert.throws(() =>
      validate({ ...release, files: [...release.files, { ...item, kind: "asset", url }] }, 3, 1000),
    )
  assert.throws(() => validate({ ...release, migration: true }, 3, 1000))
  assert.equal(needsCopy(release, { ...release, components: { ...release.components, wterm: "b" } }), false)
  assert.equal(needsCopy(release, { ...release, components: { ...release.components, sdk: "new" } }), true)
  assert.ok(!compatible({ ...release, components: { ...release.components, wisp: "2" } }))
})
test("HTML and package downloads cannot be truncated or replaced with equal-sized data", async () => {
  const blob = new Blob(["한글!"])
  const asset = { ...release.files[0], sha256: createHash("sha256").update("한글!").digest("hex") }
  assert.equal(await verifyFile(blob, asset), true)
  assert.equal(await verifyFile(new Blob(["한글?"]), asset), false)
  assert.equal(await verifyFile(blob.slice(0, 5), asset), false)
})
test("atomic slot switch rejects another tab and restores old combination after transaction abort", async () => {
  const a = { release, disk: "A", ready: true }
  const b = { release: { ...release, number: 4 }, disk: "B", ready: true }
  await switchSlot(undefined, a, "first")
  await assert.rejects(
    change((s) => {
      s.active = b
      throw Error("power loss")
    }),
  )
  assert.deepEqual((await readState()).active, a)
  await switchSlot(a, b, "upgrade")
  await assert.rejects(switchSlot(a, a, "stale"), /다른 창/)
  assert.deepEqual((await readState()).previous, a)
  const s = await switchSlot(b, a, "rollback")
  assert.equal(s.highest, 4)
  assert.deepEqual(s.active, a)
  assert.deepEqual(s.previous, b)
})
test("HEAD, full and single byte ranges use the same strong validator", async () => {
  const file = new Blob(["0123456789"])
  const response = (range?: string, method = "GET", headers = {}) =>
    diskResponse(
      new Request("https://app/images/d", { method, headers: { ...headers, ...(range ? { range } : {}) } }),
      file,
      sha256,
    )
  const head = response(undefined, "HEAD")
  assert.equal(head.status, 200)
  assert.equal(head.headers.get("Content-Length"), "10")
  assert.equal(await head.text(), "")
  assert.equal(await response().text(), "0123456789")
  for (const [range, expected] of [
    ["2-4", "234"],
    ["7-", "789"],
    ["-2", "89"],
    ["-20", "0123456789"],
    ["9-100", "9"],
  ]) {
    const r = response("bytes=" + range)
    assert.equal(r.status, 206)
    assert.equal(r.headers.get("ETag"), '"' + sha256 + '"')
    assert.equal(r.headers.get("Content-Length"), String(expected.length))
    assert.equal(await r.text(), expected)
  }
  for (const range of [
    "bytes=10-",
    "bytes=-0",
    "bytes=5-1",
    "bytes=-",
    "bytes=0-5,7-8",
    "other=1-2",
    "bytes=a",
  ]) {
    const bad = response(range)
    assert.equal(bad.status, 416)
    assert.equal(bad.headers.get("Content-Range"), "bytes */10")
  }
  assert.equal(response("bytes=0-1", "GET", { "If-Range": '"different"' }).status, 200)
  assert.equal(response("bytes=0-1", "GET", { "If-Match": '"different"' }).status, 412)
})
test("offline and auth isolation, cookie-based session, expiration and CSRF", async (t) => {
  const origin = "https://ipad.test"
  for (const url of [
    "/auth/login",
    "/auth/session",
    "/auth/logout",
    "/wisp/",
    "/updates/stable.json",
    "/tools",
    "/assets/a?secret",
  ]) {
    assert.equal(intercept(new Request(origin + url), origin), false)
  }
  assert.equal(intercept(new Request("https://other.test/assets/a"), origin), false)
  assert.ok(intercept(new Request(origin + "/assets/file.wasm"), origin))
  assert.equal(intercept(new Request(origin + "/assets/file.wasm", { method: "POST" }), origin), false)
  assert.deepEqual(connection(undefined, "ipad.test"), {})
  const expiresAt = Date.now() + 50000
  const csrf = "test-value"
  const fake = t.mock.method(globalThis, "fetch", async () => Response.json({ expiresAt, csrf }))
  const s = await session()
  assert.deepEqual(s, { expiresAt, csrf })
  assert.deepEqual(connection(s, "ipad.test:443"), {
    net: { kind: "net", backend: { kind: "wisp", servers: "wss://ipad.test:443/wisp/" } },
  })
  assert.throws(() => connection({ csrf, expiresAt: 1 }, "ipad.test"), SessionError)
  fake.mock.mockImplementation(async () => new Response(null, { status: 204 }))
  await logout(s)
  assert.equal(fake.mock.calls[1].arguments[0], "/auth/logout")
  const opts = fake.mock.calls[1].arguments[1] as RequestInit
  assert.equal(opts.cache, "no-store")
  assert.equal(new Headers(opts.headers).get("X-CSRF-Token"), csrf)
  for (const code of [401, 403]) {
    fake.mock.mockImplementation(async () => new Response(null, { status: code }))
    await assert.rejects(session(), (e: unknown) => e instanceof SessionError && e.status === code)
  }
  fake.mock.mockImplementation(async () => Response.json({ expiresAt: 1, csrf }))
  await assert.rejects(session(), SessionError)
})
test("names are normalized and duplicate, traversal and file/dir collisions rejected", async () => {
  const file = (path: string) =>
    Object.defineProperty(new File(["abcde"], "test"), "webkitRelativePath", { value: path })
  for (const path of ["", "../x", "/a", "./a", "a//b", "a/b/..", "a\\b", "C:/a", "a\0b", "a/\nb"])
    assert.throws(() => relative(path))
  assert.throws(() => new Selection([file("가/a"), file("가/a".normalize("NFD"))]))
  assert.throws(() => new Selection([file("foo"), file("foo/bar")]))
  assert.throws(() => new Selection([file("foo/bar"), file("foo")]))
  const fs = new Selection([file("abc/한글")])
  const flags = { read: true, write: false, append: false, truncate: false }
  assert.equal(fs.folder, "abc")
  assert.throws(() => fs.open("/abc/한글", { ...flags, write: true }), { code: "EROFS" })
  const handle = fs.open("/abc/한글", flags)
  assert.equal(new TextDecoder().decode(await handle.read(1, 3)), "bcd")
  assert.equal((await handle.read(9, 20)).length, 0)
  fs.close()
  await assert.rejects(handle.read(0, 10), { code: "ENOENT" })
  assert.ok(sensitive("project/.env.local") && sensitive("work/.ssh/config") && !sensitive("demo/keys.txt"))
})
test("file provider errors report the path and do not signal success", async () => {
  let message = ""
  const source = new File(["data"], "사진.txt")
  source.slice = () => {
    throw Error("device removed")
  }
  const fs = new Selection([source], (m) => (message = m))
  const h = fs.open("/사진.txt", { read: true, write: false, append: false, truncate: false })
  await assert.rejects(h.read(0, 3), { code: "EIO" })
  assert.match(message, /사진.txt/)
})
test("disk fault aborts the running copy and prevents later writes", async () => {
  const fs = new Selection([new File(["original"], "test")])
  const tasks: string[] = []
  const writes = new AbortController()
  const vm = {
    async exec(name: string, _args: string[], opts: { signal: AbortSignal }) {
      tasks.push(name)
      if (name === "cp") {
        writes.abort(Error("디스크 쓰기 실패"))
        opts.signal.throwIfAborted()
      }
      return { exitCode: 0, stdout: "" }
    },
  } as unknown as KernelHandle
  await assert.rejects(copyProject(vm, fs, "first", writes.signal), /디스크 쓰기 실패/)
  await assert.rejects(copyProject(vm, fs, "second", writes.signal), /디스크 쓰기 실패/)
  assert.deepEqual(tasks, ["sh", "cp"])
})
test("split, swap, hidden window lifecycle, rotation and focus", () => {
  let s = layout(initial, { type: "open", tab: { id: "one", title: "One" } })
  s = layout(s, { type: "split" })
  s = layout(s, { type: "open", tab: { id: "two", title: "Two" } })
  s = layout(s, { type: "ratio", value: 1 })
  assert.equal(s.ratio, 0.72)
  assert.deepEqual(visible(s, 600), ["two"])
  s = layout(s, { type: "swap" })
  assert.deepEqual(visible(s, 1024), ["two", "one"])
  s = layout(s, { type: "windows", windows: [{ id: "gui", title: "Foot", kind: "gui" }] })
  assert.deepEqual(s.slots, ["gui", "one"])
  assert.equal(s.tabs.length, 3)
  s = layout(s, { type: "windows", windows: [] })
  assert.equal(s.focus, "one")
  assert.equal(s.tabs.length, 2)
})
test("insufficient quota prevents preparation", async (t) => {
  Object.defineProperty(navigator, "storage", {
    configurable: true,
    value: { estimate: async () => ({ quota: 100, usage: 90 }) },
  })
  t.after(() => {
    Reflect.deleteProperty(navigator, "storage")
  })
  await assert.rejects(space(11), /공간 부족/)
  await space(10)
})

test("the signed Alpine image is optional, isolated and included in download estimates only when installed", () => {
  const alpine = {
    kind: "image" as const,
    size: 10,
    sha256: "b".repeat(64),
    url: "/images/" + "b".repeat(64) + ".erofs",
  }
  const multi = { ...release, alpine, components: { ...release.components, alpine: "alpine-3.24.4-aabb" } }
  validate(multi, 0, 1000)
  assert.deepEqual(filesFor(multi, ["debian"]), release.files)
  assert.deepEqual(filesFor(multi, ["alpine"]), [...release.files.slice(0, 2), alpine])
  assert.equal(filesFor(multi, ["debian", "alpine"]).length, 4)
  assert.throws(() => imageFor(release, "alpine"), /Alpine/)
  assert.throws(() => validate({ ...multi, alpine: { ...alpine, url: "/auth/login" } }, 0, 1000))
  assert.throws(() => validate({ ...multi, alpine: { ...alpine, sha256: "c".repeat(64) } }, 0, 1000))
  assert.throws(() => validate({ ...multi, alpine: undefined }, 0, 1000))
  assert.throws(() => validate({ ...multi, alpine: release.files[2] }, 0, 1000))
  const changed = { ...multi, components: { ...multi.components, alpine: "alpine-new" } }
  assert.equal(needsCopy(multi, changed, "debian"), false)
  assert.equal(needsCopy(multi, changed, "alpine"), true)
})

test("legacy preference, per-distro resource bounds, disk floor and RAM fallback", () => {
  const active = {
    disk: "old",
    ready: true,
    release,
    other: { disk: "new", ready: true, distro: "alpine" as const, capacity: 32 },
  }
  const state = { active, highest: 1, low: true }
  assert.deepEqual(allocation(state, "debian"), { cpus: 1, memoryMiB: 1024, diskGiB: 4 })
  assert.deepEqual(allocation(state, "alpine"), { cpus: 2, memoryMiB: 1536, diskGiB: 32 })
  const selected = slotFor(active, "alpine")!
  assert.equal(selected.disk, "new")
  assert.equal(selected.other?.disk, "old")
  assert.equal(distroOf(selected.other), "debian")
  assert.equal(slotFor(selected, "debian")?.disk, "old")
  const max = { cpus: 16, memoryMiB: 4096, diskGiB: 256 }
  assert.deepEqual(kernelResources(max).memoryFallbackMiB, [2048, 1536, 1024, 768, 512])
  assert.deepEqual(kernelResources({ ...max, memoryMiB: 512 }).memoryFallbackMiB, [])
  for (const values of [
    { cpus: 0 },
    { cpus: 17 },
    { cpus: 2.5 },
    { memoryMiB: 0 },
    { memoryMiB: 8192 },
    { diskGiB: -1 },
    { diskGiB: NaN },
  ])
    assert.throws(() => validateResources({ ...max, ...values }))
})

test("live CPU excludes idle, IO wait and double counted guest ticks; Linux available memory and disk stay independent", () => {
  const sample = (cpu: string) =>
    "cpu " + cpu + "\nMemTotal: 2048 kB\nMemAvailable: 512 kB\n/dev/wdb 4000 100 3800 3% /data\n"
  const initial = parseUsage(sample("1 0 1 2 3 0 0 0 0 0"))
  assert.equal(initial.cpu, undefined)
  const after = parseUsage(sample("21 0 11 62 13 0 0 0 19 0"), initial.counters)
  assert.equal(after.cpu, 30)
  assert.equal(after.memory.used, 1536 * 1024)
  assert.equal(after.disk.used, 100 * 1024)
  assert.equal(after.disk.total, 4000 * 1024)
  assert.equal(parseUsage(sample("21 0 11 62 13 0 0 0 19 0"), after.counters).cpu, undefined)
  assert.throws(() => parseUsage("bad"))
  assert.throws(() => parseUsage(sample("1 2 3 4 5 2 0 0").replace("/data", "/tmp")))
})
