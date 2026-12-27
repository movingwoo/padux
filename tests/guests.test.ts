import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  bundledBoot,
  bundledKernelUrl,
  createImageFromKwsparse,
  createKernel,
  loadKernelModule,
} from "unkernel/node"
import { Selection, command, copyProject, nextName, exportProject, projectRoot } from "../src/guest/files.ts"
import { persistent } from "../src/guest/programs.ts"
import { halt } from "../src/guest/linux.ts"
import pins from "../scripts/pins.json" with { type: "json" }

for (const distro of ["debian", "alpine"] as const)
  test("ARM64 " + distro + " worker, 9p, PTY, persistent data, reboot", { timeout: 150000 }, async () => {
    const base = await mkdtemp(join(tmpdir(), "padux-ci-"))
    const path = join(base, "linux.img")
    try {
      const template = bundledBoot(await loadKernelModule(bundledKernelUrl)).datadisk!
      await createImageFromKwsparse(path, template)
      for (const cpus of [2, 1]) {
        const vm = await createKernel({
          worker: true,
          cpus,
          memoryMiB: 1024,
          distro: ".cache/" + distro + ".erofs",
          disks: [{ kind: "file", path }],
          shm: true,
        })
        try {
          assert.equal(vm.distro?.image, distro === "alpine" ? pins.alpine.distro : pins.distro)
          assert.ok(vm.shm && vm.vsock)
          await command(vm, "sh", ["-ec", persistent + '\nmkdir -p "$HOME/Projects"'])
          assert.equal(vm.stats().cpus, cpus)
          if (distro === "debian")
            assert.equal(
              (await command(vm, "/usr/lib/kw/wlandr", ["--version"])).split("\n")[0],
              "wlandr " + pins.wland,
            )
          const project = "한글 '문서"
          const name = "테스트.txt"
          if (cpus === 2) {
            const source = new File(["hello"], name)
            Object.defineProperty(source, "webkitRelativePath", { value: project + "/" + name })
            const missing = new File(["unreadable"], "missing.txt")
            Object.defineProperty(missing, "webkitRelativePath", { value: project + "/nested/missing.txt" })
            missing.slice = () => {
              throw Error("file provider disconnected")
            }
            const interrupted = new Selection([source, missing])
            const failedMount = await vm.mount("/mnt/ipad", interrupted, { readOnly: true })
            await assert.rejects(copyProject(vm, interrupted, project), /missing\.txt|I\/O error/)
            await failedMount.unmount()
            assert.equal(await command(vm, "ls", ["-A", projectRoot]), "")

            const fs = new Selection([source])
            const mount = await vm.mount("/mnt/ipad", fs, { readOnly: true })
            const original = "/mnt/ipad/" + project + "/" + name
            assert.equal(await command(vm, "cat", [original]), "hello")
            assert.notEqual((await vm.exec("truncate", ["--size=0", original])).exitCode, 0)
            assert.equal(await nextName(vm, project), project)
            const dest = await copyProject(vm, fs, project)
            await assert.rejects(copyProject(vm, fs, project))
            assert.equal(await command(vm, "ls", ["-A", projectRoot]), project)
            assert.equal(await nextName(vm, project), project + "-2")
            const pty = await vm.spawn("sh", ["-ec", "stty size; echo changed > 테스트.txt"], {
              cols: 88,
              rows: 36,
              cwd: dest,
            })
            assert.match(await new Response(pty.output).text(), /36 88/)
            assert.equal(await command(vm, "cat", [original]), "hello")
            await mount.unmount()
            assert.equal(await source.text(), "hello")
            assert.equal(mount.mounted, false)
          }
          const single = await exportProject(vm, project + "/" + name)
          assert.equal(await single.file.text(), "changed\n")
          const archive = await exportProject(vm, project)
          assert.ok(archive.file.size > 512)
          assert.deepEqual(archive.list, [project + "/" + name])
          await halt(vm)
        } finally {
          await vm.stop()
        }
      }
    } finally {
      await rm(base, { recursive: true, force: true })
    }
  })
