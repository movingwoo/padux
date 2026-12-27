import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { cp, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import test, { type TestContext } from "node:test"
import { userService } from "../scripts/autostart.ts"
import { relayPassword, verifyPassword } from "../relay/credentials.ts"

const password = '  한글 + & $ "믹스" 🪐  '
const confirmed = password + "\n" + password + "\n"

function directory() {
  return mkdtemp(join(tmpdir(), "padux & 100% $HOME-"))
}

async function fixture(t: TestContext) {
  const root = await directory()
  for (const path of [
    "install.sh",
    "start.sh",
    "stop.sh",
    "status.sh",
    "package.json",
    "scripts",
    "src/core",
    "relay",
  ])
    await cp(path, join(root, path), { recursive: true })
  await symlink(resolve("node_modules"), join(root, "node_modules"))
  const other = createServer().listen(0, "127.0.0.1")
  await once(other, "listening")
  const address = other.address()
  assert.ok(address && typeof address !== "string")
  const { port } = address
  const url = "http://127.0.0.1:" + port + "/"
  const env = {
    ...process.env,
    HOME: root,
    XDG_CONFIG_HOME: root,
    HOST: "127.0.0.1",
    PORT: String(port),
    PADUX_AUTO_UPDATE: "0",
  }
  function run(script: string, code = 0, input = "", override = String(port)) {
    const [file, ...args] = script.split(" ")
    const result = spawnSync(join(root, file), args, {
      encoding: "utf8",
      input,
      timeout: 20000,
      env: { ...env, PORT: override },
    })
    const output = result.stdout + result.stderr
    assert.equal(result.status, code, script + "\n" + output)
    return output
  }
  t.after(() => {
    other.close()
    run("stop.sh")
  })
  t.after(() => rm(root, { recursive: true, force: true }))
  assert.match(run("start.sh", 1), /install\.sh/)
  await mkdir(join(root, "bundle/updates"), { recursive: true })
  await writeFile(join(root, "bundle/updates/stable.json"), "{}")
  await writeFile(join(root, "bundle/index.html"), "fixture")
  return { root, run, url, other, port, env }
}

test("first install confirms a hidden password, preserves it on reinstall and rotates it explicitly", async (t) => {
  const { root, run } = await fixture(t)
  const directory = join(root, ".local")
  const path = join(directory, "wisp.password")
  for (const input of ["", "\n\n", password + "\n", password + "\ndifferent\n"]) {
    assert.ok(!run("install.sh", 1, input).includes(password))
    assert.ok(!existsSync(path))
  }
  assert.ok(!run("install.sh", 0, confirmed).includes(password))
  const first = relayPassword(directory)
  assert.ok(await verifyPassword(first, password))
  run("install.sh")
  assert.deepEqual(relayPassword(directory), first)
  run("install.sh --password", 1, "new\nwrong\n")
  assert.deepEqual(relayPassword(directory), first)
  run("install.sh --password", 0, "changed\nchanged\n")
  const next = relayPassword(directory)
  assert.ok(await verifyPassword(next, "changed"))
  assert.ok(!(await verifyPassword(next, password)))
})

test("the host reads the original port setting on restart and accepts a PORT override", async (t) => {
  const { root, run, other, port, url } = await fixture(t)
  const config = join(root, "padux.config.json")
  run("install.sh", 0, confirmed)
  assert.deepEqual(JSON.parse(await readFile(config, "utf8")), { port: 8484 })
  for (const bad of ["{", "{}", '{"port":"9000"}', '{"port":0}', '{"port":65536}', '{"port":1.5}']) {
    await writeFile(config, bad)
    assert.match(run("start.sh", 1, "", ""), /padux\.config\.json/)
  }
  other.close()
  await writeFile(config, JSON.stringify({ port }))
  run("install.sh")
  assert.ok(run("start.sh", 0, "", "").includes(url))
  run("stop.sh")
  await writeFile(config, '{"port":1}')
  assert.ok(run("start.sh").includes(url))
  assert.equal(await readFile(config, "utf8"), '{"port":1}')
})

test("install is inert, repeated starts share a server, stop is local and restarts preserve credentials", async (t) => {
  const { root, run, url, other } = await fixture(t)
  other.close()
  run("install.sh", 0, confirmed)
  assert.match(run("status.sh", 3), /미등록/)
  const path = join(root, ".local/wisp.password")
  assert.ok(existsSync(path))
  const started = run("start.sh")
  assert.ok(started.includes(url))
  assert.match(started, /PID \d+/)
  assert.equal(run("start.sh"), started)
  assert.equal(run("status.sh"), started)
  assert.equal(await (await fetch(url)).text(), "fixture")
  const secret = await readFile(path)
  assert.ok(!secret.includes(password))
  assert.ok(!(await readFile(join(root, ".local/host.log"), "utf8")).includes(password))
  assert.match(run("install.sh --password", 1, confirmed), /stop\.sh/)
  assert.equal((await stat(join(root, ".local/host.sock"))).mode & 0o777, 0o600)
  assert.match(run("install.sh --service", 1), /stop\.sh/)
  run("stop.sh")
  run("stop.sh")
  run("status.sh", 3)
  // Simulate a socket left behind by a crash.
  execFileSync(
    process.execPath,
    ["-e", 'require("node:net").createServer().listen(".local/host.sock", () => process.exit())'],
    { cwd: root },
  )
  assert.ok(run("start.sh").includes(url))
  assert.deepEqual(await readFile(path), secret)
})

test("direct serving shares status, password exclusion and stop with the shortcuts", async (t) => {
  const { root, run, url, other, env } = await fixture(t)
  other.close()
  run("install.sh", 0, confirmed)
  const child = spawn(process.execPath, [join(root, "scripts/serve.ts")], { env, timeout: 15000 })
  const exit = once(child, "exit")
  try {
    await once(child.stdout, "data")
    assert.ok(run("status.sh").includes(url))
    assert.match(run("install.sh --password", 1, "next\nnext\n"), /stop\.sh/)
    run("stop.sh")
    assert.equal((await exit)[0], 0)
    run("status.sh", 3)
  } finally {
    child.kill()
  }
})

test("starting during a password prompt prevents the subsequent replacement", async (t) => {
  const { root, run, other, env } = await fixture(t)
  other.close()
  run("install.sh", 0, confirmed)
  const path = join(root, ".local/wisp.password")
  const before = await readFile(path)
  const prompt = `
    import { configurePassword } from "./scripts/password.ts"
    process.stdin.once("resume", () => process.stdin.once("data", () => console.log("first line")))
    await configurePassword(true)
  `
  const child = spawn(process.execPath, ["--input-type=module", "-e", prompt], {
    cwd: root,
    env,
    timeout: 15000,
  })
  const exit = once(child, "exit")
  try {
    child.stdin.write("next\n")
    await once(child.stdout, "data")
    run("start.sh")
    child.stdin.end("next\n")
    assert.equal((await exit)[0], 1)
    assert.deepEqual(await readFile(path), before)
  } finally {
    child.kill()
  }
})

test("after a host upgrade, install restores only missing shortcuts to the original folder", async (t) => {
  const { root, run, other } = await fixture(t)
  other.close()
  const version = "v0.1.1-fixture"
  const active = join(root, ".local/releases", version, "padux")
  await mkdir(active, { recursive: true })
  for (const file of ["start.sh", "stop.sh", "status.sh", "scripts", "bundle"])
    await cp(join(root, file), join(active, file), { recursive: true })
  await symlink(join(root, "src"), join(active, "src"))
  await symlink(join(root, "relay"), join(active, "relay"))
  await rm(join(root, "start.sh"))
  await writeFile(join(active, "status.sh"), "must not overwrite")
  await writeFile(join(root, ".local/active"), version)
  run("install.sh", 0, confirmed)
  run("start.sh")
  assert.match(run("status.sh"), /실행 중/)
  assert.ok(existsSync(join(root, ".local/wisp.password")))
  assert.ok(!existsSync(join(active, ".local")))
})

test("a port held by another process never counts as a successful start", async (t) => {
  const { run, other } = await fixture(t)
  run("install.sh", 0, confirmed)
  assert.match(run("start.sh", 1), /host\.log/)
  run("status.sh", 3)
  run("stop.sh")
  assert.ok(other.listening)
})

test("systemd registration uses the user manager and escapes paths without persisting tokens", async (t) => {
  const root = await directory()
  t.after(() => rm(root, { recursive: true, force: true }))
  const previous = process.env
  t.after(() => {
    process.env = previous
  })
  process.env = {
    ...previous,
    PATH: root,
    XDG_CONFIG_HOME: root,
    PADUX_GITHUB_TOKEN: "private-token",
    PORT: "17890",
  }
  const commands = join(root, "commands")
  await writeFile(join(root, "systemctl"), '#!/bin/sh\necho "$@" >> "$XDG_CONFIG_HOME/commands"\n', {
    mode: 0o755,
  })
  const service = userService(root, "linux")
  assert.equal(service.installed, false)
  service.register()
  const unit = await readFile(service.file, "utf8")
  assert.ok(unit.includes("100%% $$HOME-"))
  assert.ok(unit.includes('Environment="PORT=17890"'))
  assert.ok(!unit.includes("private-token"))
  assert.ok(!userService(root + "-other", "linux").installed)
  service.start()
  service.stop(false)
  assert.ok(existsSync(service.file))
  service.stop(true)
  assert.ok(!existsSync(service.file))
  const calls = (await readFile(commands, "utf8")).trim().split("\n")
  assert.ok(calls.every((line) => line.startsWith("--user ")))
  for (const action of ["enable", "start", "stop", "disable --now"])
    assert.ok(calls.includes("--user " + action + " " + service.name))
})
