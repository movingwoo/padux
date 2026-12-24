import { useEffect, useState } from "react"
import { Activity, Cpu, MemoryStick, HardDrive, ChevronDown } from "lucide-react"
import {
  cpuChoices,
  diskChoices,
  GiB,
  memoryChoices,
  memoryLabel,
  type Resources,
} from "../core/resources.ts"
import { bytes } from "../core/install.ts"
import { readUsage, percent, type Counters, type Usage } from "../guest/usage.ts"
import type { Guest } from "../guest/linux.ts"

export interface AllocationProps {
  value: Resources
  change: (value: Resources) => void
  minimum: number
  quota?: StorageEstimate
  disabled?: boolean
}
export function ResourceFields({ value, change, minimum, quota, disabled }: AllocationProps) {
  const free = (quota?.quota ?? Infinity) - (quota?.usage ?? 0)
  const fields = [
    { key: "cpus", name: "CPU", icon: Cpu, options: cpuChoices, format: (n: number) => n + "개" },
    { key: "memoryMiB", name: "RAM", icon: MemoryStick, options: memoryChoices, format: memoryLabel },
    {
      key: "diskGiB",
      name: "디스크",
      icon: HardDrive,
      options: diskChoices.filter((n) => n >= minimum),
      format: (n: number) => n + " GiB",
    },
  ] as const
  return (
    <div>
      <div className="resource-fields">
        {fields.map(({ key, name, icon: Icon, options, format }) => (
          <label key={key}>
            <span>
              <Icon />
              {name}
            </span>
            <select
              aria-label={name}
              disabled={disabled}
              value={value[key]}
              onChange={(e) => change({ ...value, [key]: Number(e.currentTarget.value) })}
            >
              {options.map((n) => (
                <option key={n} value={n}>
                  {format(n)}
                </option>
              ))}
            </select>
            <ChevronDown />
          </label>
        ))}
      </div>
      {value.diskGiB * GiB > free && (
        <p className="resource-warning">
          디스크 용량이 사이트 여유 공간보다 큽니다. 실제 저장량은 사이트 한도 내에서 늘어납니다.
        </p>
      )}
      {(value.memoryMiB > 2048 || value.cpus > 4) && (
        <p className="resource-warning">높은 설정에서는 기기 부담이 커져 앱이 종료될 수 있습니다.</p>
      )}
    </div>
  )
}
export function useUsage(guest: Guest | undefined, paused: boolean) {
  const [usage, setUsage] = useState<Usage>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setUsage(undefined)
    setFailed(false)
    if (!guest || guest.recovery || paused) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined
    let previous: Counters | undefined
    async function sample() {
      if (!guest || document.hidden) return
      const current = new AbortController()
      controller = current
      try {
        const data = await readUsage(guest.vm, previous, current.signal)
        if (current.signal.aborted) return
        previous = data.counters
        setUsage(data)
        setFailed(false)
        timer = setTimeout(sample, data.cpu === undefined ? 900 : 2500)
      } catch {
        if (current.signal.aborted) return
        setFailed(true)
        setUsage(undefined)
        previous = undefined
        timer = setTimeout(sample, 5000)
      }
    }
    function stop() {
      clearTimeout(timer)
      controller?.abort()
      previous = undefined
    }
    function resume() {
      stop()
      if (!document.hidden) void sample()
    }
    document.addEventListener("visibilitychange", resume)
    void sample()
    return () => {
      stop()
      document.removeEventListener("visibilitychange", resume)
    }
  }, [guest, paused])
  return { usage, failed }
}
type Readout = ReturnType<typeof useUsage>
function rows(usage?: Usage) {
  return [
    { label: "CPU", icon: Cpu, value: usage?.cpu, detail: "전체 CPU 평균" },
    {
      label: "RAM",
      icon: MemoryStick,
      value: usage && percent(usage.memory.used / usage.memory.total),
      detail: usage ? bytes(usage.memory.used) + " / " + bytes(usage.memory.total) : "",
    },
    {
      label: "디스크",
      icon: HardDrive,
      value: usage && percent(usage.disk.used / usage.disk.total),
      detail: usage ? bytes(usage.disk.used) + " / " + bytes(usage.disk.total) : "",
    },
  ]
}
export function UsageButton({ usage, failed, open }: Readout & { open: () => void }) {
  return (
    <button className="usage-button" onClick={open} aria-label="실시간 자원 사용량">
      <Activity className="meter-icon" />
      {rows(usage).map(({ icon: Icon, value, label }) => (
        <span title={label} key={label}>
          <Icon />
          {value === undefined ? (failed ? "!" : "–") : value + "%"}
        </span>
      ))}
    </button>
  )
}
export function UsagePanel({ usage, failed }: Readout) {
  return (
    <section className="usage-panel" aria-label="Linux 실시간 자원 사용량">
      <h3>
        <Activity />
        실시간 사용량 <small>{failed ? "재시도 중" : usage ? "2.5초 간격" : "측정 중"}</small>
      </h3>
      {rows(usage).map(({ label, value, detail, icon: Icon }) => (
        <div key={label} className="metric">
          <div>
            <Icon />
            {label}
            <small>{detail}</small>
            <strong>{value === undefined ? "–" : value + "%"}</strong>
          </div>
          <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
            <i
              style={{ width: (value ?? 0) + "%", background: (value ?? 0) >= 90 ? "#ffc276" : undefined }}
            />
          </div>
        </div>
      ))}
    </section>
  )
}
