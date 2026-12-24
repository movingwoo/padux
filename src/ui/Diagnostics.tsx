import { useEffect, useState } from "react"
import { ClipboardList } from "lucide-react"
import type { Guest } from "../guest/linux.ts"
import { command } from "../guest/files.ts"
import type { Release } from "../core/release.ts"
import { bytes } from "../core/install.ts"
import { Note, Row, SaveFile, type Run } from "./shared.tsx"
import type { Program } from "../guest/programs.ts"
import { programs } from "../guest/programs.ts"

import type { Usage } from "../guest/usage.ts"
import type { Checks } from "../core/state.ts"

export function Diagnostics({
  guest,
  release,
  reading,
  checks,
  run,
  error,
}: {
  guest: Guest
  release: Release
  reading?: Usage
  checks: Checks
  run: Run
  error: (s: string) => void
}) {
  const [build, setBuild] = useState("")
  const [versions, setVersions] = useState<string[]>([])
  const [file, setFile] = useState<File>()
  const stats = guest.vm.stats()
  const standalone = matchMedia("(display-mode: standalone)").matches
  async function refresh() {
    const result = await command(guest.vm, "sh", [
      "-c",
      `
     df -h /data | tail -1
     for prog in git foot /usr/bin/docker codex; do
       if command -v "$prog" >/dev/null; then "$prog" --version 2>&1 | head -1; else echo '미설치'; fi
     done
   `,
    ])
    const [next, ...tools] = result.split("\n")
    const versions = tools.map((v) =>
      v.includes("미설치") ? v : (v.match(/\d+\.\d+(?:\.\d+)?/)?.[0] ?? "확인 불가"),
    )
    setVersions(versions)
    return { df: next, tools: versions }
  }
  useEffect(() => {
    if (!guest.recovery) void refresh().catch((e) => error(String(e)))
  }, [guest])
  return (
    <>
      <Row name="실제 자원">
        {stats.cpus} CPU · {guest.vm.memoryMiB} MiB {stats.cpuLimit?.reason}
      </Row>
      <Row name="Wayland">{guest.relay || "사용 불가"}</Row>
      <Row name="가상 디스크">{bytes(guest.vm.disks[0].size)}</Row>
      {!guest.recovery && (
        <details className="report">
          <summary>호환성 검사 기록</summary>
          <div className="stack">
            {["Git", "Foot", "Docker", "Codex"].map((tool, i) => (
              <Row key={tool} name={tool}>
                {versions[i] || "확인 중"}
              </Row>
            ))}
            {Object.entries(checks).map(([tool, status]) => (
              <Row key={tool} name={programs[tool as Program].label}>
                {status.ok ? "통과" : "실패"} · {new Date(status.at).toLocaleDateString("ko-KR")}
              </Row>
            ))}
            <Row name="실행 방식">{standalone ? "홈 화면 앱" : "브라우저 탭"}</Row>
            <label>
              iPadOS 빌드
              <input
                placeholder="설정에서 확인 후 입력"
                value={build}
                onChange={(e) => {
                  setBuild(e.target.value)
                  setFile(undefined)
                }}
              />
            </label>
            <Note>
              설치된 도구와 검사 결과를 기기에 저장합니다. 계정 정보와 작업 경로는 기록하지 않습니다.
            </Note>
            <button
              className="secondary"
              onClick={() =>
                run("검사 기록 준비", async () => {
                  const tools = await refresh()
                  const { usage, quota } = await navigator.storage.estimate()
                  const report = {
                    at: new Date().toISOString(),
                    build,
                    standalone,
                    release: release.number,
                    distro: guest.distro,
                    components: release.components,
                    diskBytes: guest.vm.disks[0].size,
                    usageSample: reading
                      ? { cpuPercent: reading.cpu, memory: reading.memory, disk: reading.disk }
                      : undefined,
                    memoryMiB: guest.vm.memoryMiB,
                    cpus: stats.cpus,
                    cpuLimit: stats.cpuLimit?.reason,
                    relay: guest.relay,
                    usage: bytes(usage ?? 0),
                    quota: bytes(quota ?? 0),
                    ...tools,
                    checks,
                  }
                  setFile(
                    new File([JSON.stringify(report, null, 2)], "padux-check-" + Date.now() + ".json", {
                      type: "application/json",
                    }),
                  )
                })
              }
            >
              <ClipboardList />
              검사 기록 준비
            </button>
            {file && <SaveFile file={file} clear={() => setFile(undefined)} error={error} />}
          </div>
        </details>
      )}
    </>
  )
}
