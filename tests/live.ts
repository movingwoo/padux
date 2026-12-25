// Opt-in integration test. Only an isolated, generated disk is connected to the loopback fixture.
import { createServer } from "node:http"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import assert from "node:assert/strict"
import {
  createKernel,
  createImageFromKwsparse,
  bundledBoot,
  bundledKernelUrl,
  loadKernelModule,
  type WorkerKernel,
} from "unkernel/node"
import { contract } from "../relay/contract.ts"
import { toolScript } from "../src/guest/programs.ts"
import { halt } from "../src/guest/linux.ts"
import { command } from "../src/guest/files.ts"
import { previewClient, previewURL } from "../src/guest/preview.ts"

const alpine = process.env.PADUX_DISTRO === "alpine"
const base = await mkdtemp(join(tmpdir(), "padux-live-"))
const path = join(base, "debian.img")
const spec = {
  worker: true,
  cpus: 2,
  memoryMiB: 1536,
  distro: alpine ? ".cache/alpine.erofs" : ".cache/debian.erofs",
  disks: [{ kind: "file" as const, path }],
  shm: true,
} as const
const id = randomUUID(),
  origin = "https://test.example"
const relay = contract({
  origin,
  owner: id,
  identify: async (req) => (req.headers["x-test-id"] === id ? id : undefined),
})
const srv = createServer(relay.handle).on("upgrade", relay.upgrade)
let vm: WorkerKernel | undefined
async function run(vm: WorkerKernel, script: string) {
  const proc = await vm.spawn(
    alpine ? "sh" : "bash",
    ["-ec", "mkdir -p ~/Projects; cd ~/Projects; " + script],
    {
      pty: false,
      env: { DEBIAN_FRONTEND: "noninteractive", LANG: "C.UTF-8" },
      signal: AbortSignal.timeout(900000),
    },
  )
  await proc.stdin.close()
  function pipe(stream: ReadableStream<Uint8Array>) {
    return stream.pipeTo(
      new WritableStream({
        write(b) {
          process.stdout.write(b)
        },
      }),
    )
  }
  const [status] = await Promise.all([proc.ended, pipe(proc.stdout), pipe(proc.stderr)])
  assert.deepEqual(status, { type: "exit", code: 0 })
}
try {
  const module = await loadKernelModule(bundledKernelUrl)
  await createImageFromKwsparse(path, bundledBoot(module).datadisk!)
  srv.listen(0, "127.0.0.1")
  await once(srv, "listening")
  const addr = srv.address()
  assert.ok(addr && typeof addr !== "string")
  const host = "127.0.0.1:" + addr.port
  const auth = await fetch("http://" + host + "/auth/login", {
    redirect: "manual",
    headers: { "X-Test-Id": id },
  })
  assert.equal(auth.status, 303)
  const cookie = auth.headers.get("set-cookie")!.split(";")[0]
  vm = await createKernel({
    ...spec,
    disks: [...spec.disks],
    net: {
      kind: "net",
      backend: {
        kind: "wisp",
        servers: "ws://" + host + "/wisp/",
        headers: { Origin: origin, Cookie: cookie },
      },
    },
  })
  await run(vm, toolScript(alpine ? "apk" : "apt"))
  await run(
    vm,
    "git init; echo test > readme; git add readme; git -c user.name=Padux -c user.email=test@example.org commit -m smoke",
  )
  for (const tool of alpine
    ? (["install", "sandbox"] as const)
    : (["docker", "hello", "install", "sandbox"] as const))
    await run(vm, toolScript(tool))
  await halt(vm)
  vm = await createKernel({ ...spec, disks: [...spec.disks] })
  assert.equal(vm.stats().net, undefined)
  if (alpine) await run(vm, 'git log -1 --oneline; test -z "$(git status --porcelain)"; codex --version')
  else {
    await run(vm, toolScript("offline"))
    await run(
      vm,
      `docker run --pull=never --rm -d --name padux-web -p 8080:80 busybox:1.37 sh -c 'echo padux-web > index.html; httpd -f -p 80'`,
    )
    const load = previewClient(vm, AbortSignal.timeout(15000))
    const page = await load(previewURL("8080"))
    assert.equal(page.status, 200)
    assert.equal(new TextDecoder().decode(page.body).trim(), "padux-web")
    await run(vm, "docker stop padux-web")
    await run(
      vm,
      'git log -1 --oneline; test -z "$(git status --porcelain)"; codex --version; foot --version',
    )
    const result = await command(vm, "docker", ["info", "--format", "{{.DockerRootDir}}"])
    assert.equal(result, "/data/distros/debian/docker")
  }
  await halt(vm)
} finally {
  await vm?.stop()
  relay.close()
  srv.close()
  await rm(base, { recursive: true, force: true })
}
