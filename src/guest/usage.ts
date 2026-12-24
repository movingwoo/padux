import type { KernelHandle } from "unkernel/web"
import { command } from "./files.ts"

export interface Counters {
  total: number
  idle: number
}
export interface Usage {
  counters: Counters
  cpu?: number
  memory: { used: number; total: number }
  disk: { used: number; total: number }
}
export const percent = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 100)
export function parseUsage(stdout: string, previous?: Counters): Usage {
  const lines = stdout.trim().split("\n")
  const cpu = lines[0].trim().split(/\s+/)
  // guest and guest_nice are already counted in user and nice.
  const times = cpu.slice(1, 9).map(Number)
  const total = times.reduce((sum, n) => sum + n, 0)
  const idle = times[3] + times[4]
  const kib = (name: string) => Number(lines.find((l) => l.startsWith(name + ":"))?.split(/\s+/)[1]) * 1024
  const ram = kib("MemTotal")
  const available = kib("MemAvailable")
  const df = lines.at(-1)!.trim().split(/\s+/)
  const disk = { total: Number(df[1]) * 1024, used: Number(df[2]) * 1024 }
  if (
    cpu[0] !== "cpu" ||
    times.length !== 8 ||
    times.some((n) => !Number.isSafeInteger(n) || n < 0) ||
    !(
      ram > 0 &&
      available >= 0 &&
      available <= ram &&
      disk.total > 0 &&
      disk.used >= 0 &&
      disk.used <= disk.total
    ) ||
    df.at(-1) !== "/data"
  )
    throw Error("Linux 자원 사용량 응답 오류")
  return {
    counters: { total, idle },
    cpu:
      previous && total > previous.total && idle >= previous.idle
        ? percent(1 - (idle - previous.idle) / (total - previous.total))
        : undefined,
    memory: { total: ram, used: ram - available },
    disk,
  }
}

export async function readUsage(vm: KernelHandle, previous?: Counters, signal?: AbortSignal) {
  const data = await command(
    vm,
    "sh",
    [
      "-ec",
      `
   head -n 1 /proc/stat
   grep -E '^Mem(Total|Available):' /proc/meminfo
   df -kP /data | tail -n 1
 `,
    ],
    7000,
    signal,
  )
  return parseUsage(data, previous)
}
