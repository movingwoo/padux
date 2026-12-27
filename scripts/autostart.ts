import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

export function userService(root: string, platform = process.platform) {
  // Two installations under one account must never stop or replace one another.
  const id = createHash("sha256").update(root).digest("hex").slice(0, 12)
  const launchd = platform === "darwin"
  const name = launchd ? "io.github.movingwoo.padux." + id : "padux-" + id + ".service"
  const file = launchd
    ? join(homedir(), "Library/LaunchAgents", name + ".plist")
    : join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd/user", name)
  const domain = "gui/" + process.getuid!()
  const target = domain + "/" + name
  const systemctl = (...args: string[]) =>
    execFileSync("systemctl", ["--user", ...args], { stdio: "inherit" })
  const loaded = () => spawnSync("launchctl", ["print", target], { stdio: "ignore" }).status === 0

  function register() {
    if (launchd) execFileSync("launchctl", ["print", domain], { stdio: "ignore" })
    else systemctl("show", "--property=Version")
    const args = [process.execPath, join(root, "scripts/host.ts"), "--foreground"]
    // Allow only non-secret startup settings. Never copy the shell environment into a unit.
    const env = {
      PATH: dirname(process.execPath) + ":/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
      HOST: process.env.HOST || "127.0.0.1",
      PORT: process.env.PORT || "",
      PADUX_AUTO_UPDATE: process.env.PADUX_AUTO_UPDATE === "1" ? "1" : "0",
      PADUX_KEY: process.env.PADUX_KEY || "",
    }
    const contents = launchd
      ? execFileSync("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "--", "-"], {
          input: JSON.stringify({
            Label: name,
            ProgramArguments: args,
            EnvironmentVariables: env,
            RunAtLoad: true,
            StandardOutPath: join(root, ".local/host.log"),
            StandardErrorPath: join(root, ".local/host.log"),
          }),
        })
      : systemdUnit(args, env)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, contents, { flag: "wx", mode: 0o600 })
    if (!launchd) {
      try {
        systemctl("daemon-reload")
        systemctl("enable", name)
      } catch (error) {
        unlinkSync(file)
        throw error
      }
    }
  }

  function start() {
    if (!launchd) systemctl("start", name)
    else if (loaded()) execFileSync("launchctl", ["kickstart", target])
    else execFileSync("launchctl", ["bootstrap", domain, file])
  }

  function stop(remove: boolean) {
    if (!launchd) systemctl(...(remove ? ["disable", "--now"] : ["stop"]), name)
    else if (loaded()) execFileSync("launchctl", ["bootout", target])
    if (remove) {
      unlinkSync(file)
      if (!launchd) systemctl("daemon-reload")
    }
  }

  return {
    installed: existsSync(file),
    file,
    name,
    log: launchd ? ".local/host.log" : "journalctl --user -u " + name,
    register,
    start,
    stop,
  }
}

function systemdUnit(args: string[], env: Record<string, string>) {
  const quote = (s: string) => JSON.stringify(s.replaceAll("%", "%%"))
  return `[Unit]
Description=Padux

[Service]
ExecStart=${args.map((s) => quote(s.replaceAll("$", () => "$$"))).join(" ")}
${Object.entries(env)
  .map(([k, v]) => "Environment=" + quote(k + "=" + v))
  .join("\n")}

[Install]
WantedBy=default.target
`
}
