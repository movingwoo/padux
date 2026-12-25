// Optional scheduled job on a maintainer's machine. CI never needs a repository write token.
import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createHash } from "node:crypto"

const repo = "movingwoo/padux"
const cwd = await mkdtemp(join(tmpdir(), "padux-runtime-"))
const run = (command, ...args) => execFileSync(command, args, { cwd, encoding: "utf8" }).trim()
const gh = (...args) => run("gh", ...args, "--repo", repo)
const files = ["package.json", "package-lock.json", "scripts/pins.json"]
try {
  run("gh", "repo", "clone", repo, ".", "--", "--depth=1", "--branch=main")
  execFileSync(process.execPath, ["scripts/dependencies.ts"], { cwd, stdio: "inherit" })
  const diff = run("git", "diff", "--", ...files)
  if (diff) {
    const branch = "deps/linux-" + createHash("sha256").update(diff).digest("hex").slice(0, 12)
    const prs = JSON.parse(gh("pr", "list", "--state", "all", "--head", branch, "--json", "url"))
    if (prs.length) console.log("Already proposed", prs[0].url)
    else {
      const { sdk, wland } = JSON.parse(await readFile(join(cwd, "scripts/pins.json"), "utf8"))
      const title = "Update the Linux runtime and pinned guest assets"
      const body = [
        "Keep the kernel, guest images and Wayland client compatible with the SDK.",
        "The proposed versions are unkernel " + sdk + " and wland " + wland + ".",
        "The updater checked the upstream release tag, distro metadata and SHA-256 digests.",
        "Review the lockfile and wait for the boot, upgrade and installer checks before merging.",
        "Physical iPad testing is pending.",
      ].join("\n\n")
      run("git", "switch", "-c", branch)
      run("git", "add", "--", ...files)
      run("git", "commit", "-m", title)
      run("git", "push", "origin", "HEAD:refs/heads/" + branch)
      const pr = gh("pr", "create", "--head", branch, "--base", "main", "--title", title, "--body", body)
      const saved = JSON.parse(gh("pr", "view", pr, "--json", "title,body"))
      if (
        saved.title !== title ||
        saved.body.trim() !== body ||
        /[^\x00-\x7f]/.test(saved.title + saved.body)
      )
        throw Error("Check the English PR title and body on GitHub")
      console.log(pr)
    }
  }
} finally {
  await rm(cwd, { recursive: true, force: true })
}
