import { useEffect, useState } from "react"
import { ArrowUpRight, Box, Terminal, GitBranch, MonitorPlay, RefreshCw } from "lucide-react"
import type { Guest } from "../guest/linux.ts"
import { guiReady } from "../guest/linux.ts"
import { command, projectRoot, relative } from "../guest/files.ts"
import { codex, programs, type Program } from "../guest/programs.ts"
import { Note, Row, type Run } from "./shared.tsx"

interface Props {
  guest: Guest
  online: boolean
  blocked: boolean
  project: string
  choose: (path: string) => void
  run: Run
  launch: (name: Program | "codex" | "terminal") => void
  openGui: (cmd: string) => void
}
export function Tools({ guest, online, blocked, project, choose, run, launch, openGui }: Props) {
  const alpine = guest.distro === "alpine"
  const [versions, setVersions] = useState<string[]>([])
  const [path, setPath] = useState(project.slice(projectRoot.length + 1))
  const [app, setApp] = useState("foot")
  function refresh() {
    return command(guest.vm, "sh", [
      "-c",
      `
      for prog in git foot /usr/bin/docker codex; do
        if command -v "$prog" >/dev/null; then "$prog" --version 2>&1 | head -1; else echo '미설치'; fi
      done
    `,
    ]).then((res) => setVersions(res.split("\n")))
  }
  useEffect(() => {
    void refresh().catch(() => {})
  }, [guest])
  const tool = (key: Program) => (
    <button
      className="item"
      disabled={blocked || (!online && programs[key].network)}
      onClick={() => launch(key)}
    >
      {programs[key].label}
      <ArrowUpRight />
    </button>
  )
  return (
    <>
      <h3>작업 디렉터리</h3>
      <label>
        ~/Projects/
        <input
          placeholder="프로젝트 이름 · 비우면 기본 경로"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          autoCapitalize="off"
          spellCheck={false}
        />
      </label>
      <button
        className="secondary"
        onClick={() =>
          run("프로젝트 확인", async () => {
            const target = projectRoot + (path ? "/" + relative(path) : "")
            if ((await command(guest.vm, "realpath", [target])) !== target)
              throw Error("실제 프로젝트 경로를 선택하세요.")
            await command(guest.vm, "test", ["-d", target])
            choose(target)
          })
        }
      >
        작업 위치 선택
      </button>
      <Note>현재 경로 · {project}</Note>
      {!online && <Note>설치와 로그인에는 개인 중계를 연결한 온라인 부팅이 필요합니다.</Note>}
      <h3>
        <GitBranch />
        Linux · {alpine ? "APK" : "APT"}
      </h3>
      {tool(alpine ? "apk" : "apt")}
      <div className="buttons">
        <button className="secondary" onClick={() => launch("terminal")}>
          <Terminal />
          터미널
        </button>
        {!alpine && (
          <button className="secondary" disabled={!guiReady(guest)} onClick={() => openGui("foot")}>
            <MonitorPlay />
            Foot
          </button>
        )}
      </div>
      {guiReady(guest) && (
        <label>
          Wayland 프로그램
          <div className="inline">
            <input
              value={app}
              onChange={(e) => setApp(e.target.value)}
              autoCapitalize="off"
              spellCheck={false}
            />
            <button className="secondary" disabled={!app} onClick={() => openGui(app)}>
              실행
            </button>
          </div>
        </label>
      )}
      {alpine ? (
        <Note>
          이 Alpine 이미지에서는 터미널과 APK를 사용합니다. Wayland와 Docker 자동 설치는 Debian에서
          지원합니다.
        </Note>
      ) : (
        <>
          <h3>
            <Box />
            Docker
          </h3>
          {tool("docker")}
          {tool("hello")}
          {tool("offline")}
          <Note>
            검증은 hello-world와 ARM64 BusyBox를 사용합니다. 현재 프로젝트와 padux-check 볼륨에 테스트
            데이터를 씁니다.
          </Note>
        </>
      )}
      <h3>
        <Terminal />
        Codex CLI · {codex.version}
      </h3>
      <Note warn>
        기기 로그인은 개인 중계 인증과 별개입니다. 모델 요청 시 입력과 코드가 OpenAI로 전송될 수 있습니다.
      </Note>
      {tool("install")}
      {tool("login")}
      {tool("sandbox")}
      <button className="item" disabled={!online || blocked} onClick={() => launch("codex")}>
        Codex 시작
        <ArrowUpRight />
      </button>
      <h3>
        설치 버전
        <button
          className="icon ml-auto"
          aria-label="설치 버전 확인"
          onClick={() => run("설치 버전 확인", refresh)}
        >
          <RefreshCw />
        </button>
      </h3>
      {["Git", "Foot", "Docker", "Codex"].map((tool, i) => (
        <Row key={tool} name={tool}>
          {versions[i] || "확인 중"}
        </Row>
      ))}
    </>
  )
}
