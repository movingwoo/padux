import { allocation, chooseDisk, distroOf, installed, locked, slotFor } from "./core/state.ts"
import { GiB, names, validateResources, type Resources, type Distro } from "./core/resources.ts"
import { ResourceFields, UsageButton, UsagePanel, useUsage } from "./ui/Resources.tsx"
import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import {
  AppWindow,
  ArrowLeftRight,
  ArrowUpRight,
  Box,
  Check,
  ChevronRight,
  Columns2,
  Download,
  FolderOpen,
  Globe2,
  HardDrive,
  LayoutGrid,
  LoaderCircle,
  Maximize2,
  Monitor,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  Upload,
  WifiOff,
  Wrench,
  X,
} from "lucide-react"
import { change, diskLease, ensureCurrent, readState, type Slot, type State } from "./core/state.ts"
import {
  checkRelease,
  controlled,
  bytes,
  intact,
  needed,
  stage,
  space,
  type Progress,
} from "./core/install.ts"
import { compatible, needsCopy, type Release } from "./core/release.ts"
import { newer, productName, versionLabel } from "./core/version.ts"
import { diskInfo } from "./core/disk.ts"
import { prepareSwitch, rollback } from "./core/upgrade.ts"
import { session, SessionError, logout, type Session } from "./core/auth.ts"
import { backup, boot, guiReady, halt, support, sync, type Guest } from "./guest/linux.ts"
import { projectRoot } from "./guest/files.ts"
import { programs, toolScript, type Program } from "./guest/programs.ts"
import type { Desktop } from "./guest/gui.ts"
import { Diagnostics } from "./ui/Diagnostics.tsx"
import { Home } from "./ui/Home.tsx"
import { Files } from "./ui/Files.tsx"
import { Tools } from "./ui/Tools.tsx"
import { Workspace } from "./ui/Workspace.tsx"
import { initial, layout, type Tab } from "./ui/layout.ts"
import { labels, Note, Row, SaveFile, Switch, TabIcon, type Panel, type Run } from "./ui/shared.tsx"

function text(e: unknown) {
  return e instanceof Error ? e.message : String(e)
}
const date = (time?: number) => (time ? new Date(time).toLocaleString("ko-KR") : "기록 없음")
function freshTab(title: string, cwd?: string): Tab {
  return { id: crypto.randomUUID(), title, cwd }
}
function reducer(s: typeof initial, a: Parameters<typeof layout>[1] | { type: "reset" }) {
  return a.type === "reset" ? initial : layout(s, a)
}

export function App() {
  const [s, setState] = useState<State>({ highest: 0 })
  const [ready, setReady] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  const [usage, setUsage] = useState<StorageEstimate>()
  const [guest, setGuest] = useState<Guest>()
  const [blocked, setBlocked] = useState(false)
  const [panel, setPanel] = useState<Panel>()
  const [busy, setBusy] = useState<{ label: string; percent?: number }>()
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [project, setProject] = useState(projectRoot)
  const [archive, setArchive] = useState<File>()
  const [auth, setAuth] = useState<Session>()
  const [login, setLogin] = useState(false)
  const [net, setNet] = useState(false)
  const [sizes, setSizes] = useState<{ download: number; copy: number }>()
  const [windows, dispatch] = useReducer(reducer, initial)
  const gui = useRef<Desktop | undefined>(undefined)
  const lease = useRef<(() => Promise<void>) | undefined>(undefined)
  const activeTask = useRef(false)
  const sequence = useRef(0)
  const shutting = useRef(false)
  const restoreInput = useRef<HTMLInputElement>(null)
  const checking = useRef(false)
  const stageName = useRef("")
  const [choice, setChoice] = useState<Distro>()
  const distro = choice ?? distroOf(s.active)
  const selected = slotFor(s.active, distro)
  const resources = allocation(s, distro)
  const live = useUsage(guest, !!busy)
  const online = !!s.online
  const proposed = s.pending ?? s.staged
  const progress: Progress = (label, percent) => {
    stageName.current = label
    setBusy({ label, percent })
  }
  const close = () => {
    setPanel(undefined)
    dispatch({ type: "cancel" })
  }
  const alert = useCallback((m: string) => {
    setMessage("")
    setError(m)
  }, [])
  const notify = (m: string) => {
    setMessage(m)
    setError("")
  }
  const run: Run = async (label, work) => {
    if (activeTask.current) return
    activeTask.current = true
    setError("")
    setMessage("")
    progress(label)
    try {
      await work()
    } catch (e) {
      alert(text(e))
    } finally {
      setBusy(undefined)
      activeTask.current = false
      void refreshUsage()
    }
  }
  function refreshUsage() {
    return navigator.storage
      ?.estimate?.()
      .then(setUsage)
      .catch(() => {})
  }
  async function update(edit: (s: State) => void) {
    const state = await change(edit)
    setState(state)
    return state
  }
  async function recordFailure(number: number, stage: string) {
    await update((s) => {
      s.last = { at: Date.now(), stage, ok: false, number }
    })
  }
  async function check() {
    if (checking.current) return
    checking.current = true
    try {
      const state = await checkRelease(true)
      setState(state)
      if (!state.pending) {
        if (!state.github) notify("호스트에 새 빌드가 없습니다. GitHub 릴리스 확인 불가")
        else if (newer(state.github.version, state.active?.release.version))
          notify(
            productName(state.github.version) +
              (state.github.ready ? " · 호스트 업데이트 필요" : " · 설치 파일 준비 중"),
          )
        else notify("최신 버전입니다.")
      }
    } catch (e) {
      await update((s) => {
        s.checked = Date.now()
        s.last = { at: Date.now(), number: __RELEASE__, stage: "목록 확인", ok: false }
      })
      throw e
    } finally {
      checking.current = false
    }
  }
  useEffect(() => {
    void (async () => {
      const state = await readState()
      if (!state.active && sessionStorage.getItem("padux.install.distro") === "alpine") setChoice("alpine")
      sessionStorage.removeItem("padux.install.distro")
      setState(state)
      const problems = await support()
      setProblems(problems)
      if (state.active && state.active.release.number !== __RELEASE__)
        setProblems(["다른 버전이 활성화됐습니다. 앱을 다시 열어 주세요."])
      if (state.active && !problems.length) await controlled()
      if (state.active && state.online && navigator.onLine && Date.now() - (state.checked ?? 0) >= 86400000) {
        void check().catch(() => alert("업데이트 확인 실패 · 설치된 버전은 계속 사용할 수 있습니다."))
      }
    })()
      .catch((e) => setProblems([text(e)]))
      .finally(() => setReady(true))
    void refreshUsage()
    function viewport() {
      const v = window.visualViewport
      document.documentElement.style.setProperty("--vh", (v?.height ?? window.innerHeight) + "px")
      document.documentElement.style.setProperty("--top", (v?.offsetTop ?? 0) + "px")
    }
    viewport()
    window.visualViewport?.addEventListener("resize", viewport)
    window.visualViewport?.addEventListener("scroll", viewport)
    window.addEventListener("resize", viewport)
    return () => {
      window.visualViewport?.removeEventListener("resize", viewport)
      window.visualViewport?.removeEventListener("scroll", viewport)
      window.removeEventListener("resize", viewport)
    }
  }, [])
  useEffect(() => {
    if (!ready || !sessionStorage.getItem("padux.install.requested")) return
    const when = Number(sessionStorage.getItem("padux.install.requested"))
    sessionStorage.removeItem("padux.install.requested")
    if (s.active || problems.length || Date.now() - when > 60000) return
    if (!navigator.serviceWorker.controller) {
      alert("서비스 워커 연결 실패 · 설치를 다시 시도하세요.")
      return
    }
    void run("설치", start)
  }, [ready])
  useEffect(() => {
    if (!message) return
    const id = setTimeout(() => setMessage(""), 4200)
    return () => clearTimeout(id)
  }, [message])
  useEffect(() => {
    if (!panel) return
    void refreshUsage()
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") close()
    }
    document.addEventListener("keydown", escape)
    return () => document.removeEventListener("keydown", escape)
  }, [panel])
  useEffect(() => {
    let cancelled = false
    setSizes(undefined)
    if (panel === "updates" && proposed && s.active) {
      const current = s.active
      void Promise.all([
        needed(proposed, installed(current)),
        Promise.all(
          installed(current).map(async (d) =>
            needsCopy(current.release, proposed, d) ? ((await diskInfo(slotFor(current, d)!)).bytes ?? 0) : 0,
          ),
        ).then((sizes) => sizes.reduce((a, b) => a + b, 0)),
      ])
        .then(([download, copy]) => {
          if (!cancelled) setSizes({ download, copy })
        })
        .catch((e) => alert(text(e)))
    }
    return () => {
      cancelled = true
    }
  }, [panel, proposed, s.active])
  useEffect(() => {
    if (!guest) return
    const save = () => {
      if (document.hidden && !shutting.current)
        void sync(guest.vm).catch((e) => {
          setBlocked(true)
          alert(text(e))
        })
    }
    document.addEventListener("visibilitychange", save)
    return () => document.removeEventListener("visibilitychange", save)
  }, [guest])
  useEffect(() => {
    if (!auth || !online) return
    const id = setTimeout(
      () => {
        setNet(false)
        void authenticate().catch(() => alert("개인 중계 세션 만료 · 다시 로그인한 뒤 새 연결을 여세요."))
      },
      Math.max(1, Math.min(2147483647, auth.expiresAt - Date.now() + 100)),
    )
    return () => clearTimeout(id)
  }, [auth, online])

  async function mode(value: boolean) {
    if (guest) return
    setLogin(false)
    setError("")
    setNet(false)
    if (!value) setAuth(undefined)
    await update((s) => {
      s.online = value
    })
  }
  async function authenticate() {
    try {
      const a = await session()
      setAuth(a)
      setLogin(false)
      return a
    } catch (e) {
      setAuth(undefined)
      setNet(false)
      setLogin(e instanceof SessionError && e.status === 401)
      throw e
    }
  }
  async function release() {
    const end = lease.current
    lease.current = undefined
    if (end) await end()
  }
  function open(tab: Tab) {
    dispatch({ type: "open", tab })
    setPanel(undefined)
  }
  function terminal(cwd = project) {
    open(freshTab("터미널 " + ++sequence.current, cwd))
  }
  function preview() {
    open({ ...freshTab("웹 미리보기"), kind: "preview" })
  }
  function closeTab(id: string) {
    const tab = windows.tabs.find((t) => t.id === id)
    if (tab?.kind === "gui")
      gui.current?.wl
        .windows()
        .find((w) => w.key === id)
        ?.close()
    else if (
      tab?.kind === "preview" ||
      tab?.ended ||
      window.confirm("터미널 세션과 실행 중인 작업을 종료하시겠습니까?")
    )
      dispatch({ type: "remove", id })
  }
  function pick(d: Distro) {
    if (guest || d === distro || activeTask.current) return
    setLogin(false)
    setError("")
    setMessage("")
    setArchive(undefined)
    const base = s.active
    if (base && distroOf(base) !== d && slotFor(base, d)) {
      void run("디스크 전환", async () => {
        setState(await locked("disk", () => chooseDisk(base, d)))
        setChoice(undefined)
      })
    } else setChoice(d === distroOf(base) ? undefined : d)
  }
  function configure(value: Resources) {
    if (guest || activeTask.current) return
    void update((state) => {
      ensureCurrent(state, s.active)
      if (value.diskGiB < (selected?.capacity ?? 4)) throw Error("디스크는 축소할 수 없습니다.")
      state.allocations ??= {}
      state.allocations[distro] = validateResources(value)
    }).catch((e) => alert(text(e)))
  }
  const fields = {
    value: resources,
    minimum: selected?.capacity ?? 4,
    change: configure,
    quota: usage,
    disabled: !ready || !!guest || !!busy,
  }
  async function start() {
    let current = s
    if (!selected) {
      if (!current.active && !navigator.serviceWorker.controller) {
        sessionStorage.setItem("padux.install.distro", distro)
        sessionStorage.setItem("padux.install.requested", String(Date.now()))
        location.replace("/prepare.html")
        return
      }
      progress("서명된 설치 목록 확인")
      try {
        if (!current.active) current = await checkRelease()
        void navigator.storage.persist?.().catch(() => false)
        current = await stage(current.active?.release ?? current.pending!, progress, current.active, distro)
        setChoice(undefined)
        setState(current)
      } catch (e) {
        await recordFailure(__RELEASE__, stageName.current)
        throw e
      }
      if (current.active?.release.number !== __RELEASE__) {
        location.reload()
        return
      }
    }
    const slot = current.active!
    await controlled()
    progress("설치 파일 확인")
    if (distroOf(slot) !== distro) throw Error("다른 창에서 배포판을 변경했습니다. 다시 열어 주세요.")
    await intact(slot.release, [distro], true)
    lease.current = await diskLease()
    let started: Guest | undefined
    try {
      const state = await readState()
      ensureCurrent(state, slot)
      const assigned = allocation(state, distro)
      if (
        slot.ready &&
        assigned.diskGiB > (slot.capacity ?? 4) &&
        !window.confirm(
          names[distro] +
            " 디스크를 " +
            assigned.diskGiB +
            " GiB로 확장합니다. 확장 후 축소할 수 없습니다. 계속할까요?",
        )
      ) {
        await release()
        return
      }
      let a: Session | undefined
      if (current.online) {
        if (!compatible(slot.release)) throw Error("중계 규격이 다릅니다. 오프라인으로 시작하세요.")
        progress("개인 중계 인증")
        a = await authenticate()
      }
      setBlocked(false)
      setArchive(undefined)
      progress(names[distro] + " 부팅")
      started = await boot({
        slot,
        auth: a,
        resources: assigned,
        progress: (step) => progress(names[distro] + " 부팅 · " + step),
        error: (m) => {
          setBlocked(true)
          alert(m)
        },
        network: (connected) => {
          setNet(connected)
          if (!connected && !shutting.current)
            void authenticate()
              .then(() => alert("중계 연결 끊김 · 새 연결을 여세요."))
              .catch((e) => alert(text(e)))
        },
      })
      const capacity = started.vm.disks[0].size / GiB
      if ((!slot.ready || slot.capacity !== capacity) && !started.recovery)
        await update((s) => {
          ensureCurrent(s, slot)
          s.active!.ready = true
          s.active!.capacity = capacity
        })
      if (started.vm.memoryMiB < assigned.memoryMiB || started.vm.stats().cpus < assigned.cpus)
        notify(
          "할당 제한 · " +
            started.vm.stats().cpus +
            " CPU · " +
            started.vm.memoryMiB +
            " MiB로 부팅했습니다.",
        )
      setGuest(started)
      const running = started
      void started.vm.exited.then(async (exit) => {
        setGuest((g) => (g === running ? undefined : g))
        setProject(projectRoot)
        setPanel(undefined)
        setNet(false)
        dispatch({ type: "reset" })
        await release()
        if (!shutting.current) {
          if (exit.kind === "halt") notify(names[distro] + " 종료 완료")
          else alert("예기치 않은 종료 · " + exit.reason)
        }
      })
      sequence.current = 0
      if (started.recovery) open(freshTab("복구 콘솔"))
      else {
        terminal(projectRoot)
        if (distro === "debian" && !guiReady(started))
          alert("Wayland를 사용할 수 없습니다. 공유 메모리와 wlandr 버전을 확인하세요.")
      }
    } catch (e) {
      if (started) await halt(started.vm).catch(() => started!.vm.stop())
      await release()
      throw e
    }
  }
  async function shutdown() {
    if (!guest) return
    shutting.current = true
    try {
      progress("동기화 및 정상 종료")
      await halt(guest.vm)
      await release()
      close()
    } finally {
      shutting.current = false
    }
  }
  async function save() {
    if (!guest) return
    try {
      await sync(guest.vm)
      notify("디스크 저장 완료")
    } catch (e) {
      setBlocked(true)
      throw e
    }
  }
  function launch(key: Program | "terminal" | "codex") {
    if (key === "terminal") {
      terminal()
      return
    }
    if (blocked) return
    if (key === "codex") open({ ...freshTab("Codex", project), file: "codex" })
    else
      open({
        ...freshTab(programs[key].label, project),
        file: distro === "alpine" ? "sh" : "bash",
        args: ["-c", toolScript(key)],
        task: key,
      })
  }
  function openGui(app: string) {
    void run("Wayland 실행", async () => {
      if (!guest || !gui.current) throw Error("Wayland 준비 상태를 확인하세요.")
      if (!/^[a-zA-Z0-9_][\w.+-]*$/.test(app)) throw Error("실행 파일 이름만 입력하세요.")
      if ((await guest.vm.exec("which", [app])).exitCode !== 0)
        throw Error(app + " 미설치 · 개발 도구에서 설치하세요.")
      const proc = await guest.vm.spawn("wland", [app], {
        pty: false,
        cwd: project,
        env: { LANG: "C.UTF-8" },
      })
      await proc.stdin.close()
      void proc.stdout.pipeTo(new WritableStream()).catch(() => {})
      let log = ""
      const decoder = new TextDecoder()
      void proc.stderr
        .pipeTo(
          new WritableStream({
            write: (b) => {
              log = (log + decoder.decode(b, { stream: true })).slice(-600)
            },
          }),
        )
        .catch(() => {})
      void proc.ended.then((code) => {
        if (code.type === "exit" && code.code !== 0) {
          dispatch({ type: "cancel" })
          alert(log || app + " 실행 실패")
        }
      })
      setPanel(undefined)
    })
  }
  async function prepare(r: Release) {
    try {
      await space((sizes?.download ?? 0) + (sizes?.copy ?? 0))
      setState(await stage(r, progress, s.active, "update"))
    } catch (e) {
      await recordFailure(r.number, stageName.current)
      throw e
    }
  }
  async function apply(active: Slot, r: Release, file?: File) {
    try {
      if (guest) await shutdown()
      const next = await prepareSwitch(active, r, progress, file)
      setState(next)
      if (next.active?.disk !== active.disk || next.active?.release.number !== active.release.number)
        location.reload()
    } catch (e) {
      await recordFailure(r.number, stageName.current)
      throw e
    }
  }
  function recordTest(tab: Tab, ok: boolean) {
    const name = tab.task,
      disk = s.active?.disk
    if (!name || !disk) return
    void update((state) => {
      state.checks ??= {}
      state.checks[disk] ??= {}
      state.checks[disk][name] = { ok, at: Date.now() }
    }).catch((e) => alert(text(e)))
    if (!ok && name === "sandbox") alert("Codex 샌드박스 검사 실패 · 보호 설정과 호환성을 확인하세요.")
  }
  const current = s.active?.release
  const version = current?.version ?? __PRODUCT_VERSION__
  const showPending = proposed && proposed.number !== current?.number
  const hostUpdate = s.github && newer(s.github.version, (proposed ?? current)?.version)
  const updateStatus = showPending ? "새 버전" : hostUpdate ? "호스트 업데이트" : undefined
  const link = (target: Panel, icon: React.ReactNode, extra?: string) => (
    <button className="item" onClick={() => setPanel(target)}>
      <span>
        {icon}
        {labels[target]}
      </span>
      {extra}
      <ChevronRight />
    </button>
  )
  return (
    <div className={"frame " + (guest ? "booted" : "")}>
      <header inert={!!panel || !!busy}>
        <button
          className="brand"
          onClick={() => setPanel(guest ? "sessions" : "settings")}
          aria-label="Padux"
        >
          <img src="/padux.svg" alt="" />
          Padux
        </button>
        {guest && (
          <>
            <div className="toolbar">
              <button className="icon" aria-label="세션" onClick={() => setPanel("sessions")}>
                <LayoutGrid />
              </button>
              {!guest.recovery && (
                <>
                  <button className="icon" aria-label="새 터미널" onClick={() => terminal()}>
                    <Plus />
                  </button>
                  <button className="icon" aria-label="파일" onClick={() => setPanel("files")}>
                    <FolderOpen />
                  </button>
                  <button className="icon" aria-label="개발 도구" onClick={() => setPanel("tools")}>
                    <Wrench />
                  </button>
                  <button className="icon wide" aria-label="웹 미리보기" onClick={preview}>
                    <AppWindow />
                  </button>
                  <button
                    className="icon wide"
                    aria-label={windows.slots.length === 2 ? "전체 화면" : "화면 분할"}
                    disabled={!windows.focus}
                    onClick={() => {
                      if (windows.slots.length === 2) dispatch({ type: "single" })
                      else {
                        dispatch({ type: "split" })
                        setPanel("sessions")
                      }
                    }}
                  >
                    {windows.slots.length === 2 ? <Maximize2 /> : <Columns2 />}
                  </button>
                  {windows.slots.length === 2 && (
                    <button
                      className="icon wide"
                      aria-label="위치 교환"
                      onClick={() => dispatch({ type: "swap" })}
                    >
                      <ArrowLeftRight />
                    </button>
                  )}
                </>
              )}
            </div>
          </>
        )}
        <div className="ml-auto flex items-center gap-1">
          {guest && !guest.recovery && <UsageButton {...live} open={() => setPanel("settings")} />}
          <button className="connection" aria-label="개인 중계" onClick={() => setPanel("network")}>
            {online ? <Globe2 /> : <WifiOff />}
            <span>{online ? (net ? "연결됨" : auth ? "인증됨" : "온라인") : "오프라인"}</span>
          </button>
          <button className="icon" aria-label="설정" onClick={() => setPanel("settings")}>
            <Settings />
            {(showPending || hostUpdate) && <i className="badge" />}
          </button>
          {guest && (
            <button className="icon" aria-label="저장 및 종료" onClick={() => setPanel("power")}>
              <Power />
            </button>
          )}
        </div>
      </header>
      {blocked && guest && (
        <div className="disk-error">디스크 오류 · 설치와 복사 중지. 작업 파일을 내보내세요.</div>
      )}
      {guest ? (
        <Workspace
          layout={windows}
          guest={guest}
          result={recordTest}
          dispatch={dispatch}
          gui={gui}
          active={!panel && !busy}
          close={closeTab}
          launcher={() => setPanel("sessions")}
          error={alert}
        />
      ) : (
        <Home
          state={s}
          usage={usage}
          problems={problems}
          pending={!ready}
          obscured={!!panel || !!busy}
          start={() => run("시작", start)}
          online={online}
          setMode={(v) => void mode(v).catch((e) => alert(text(e)))}
          fields={fields}
          distro={distro}
          pick={pick}
          updates={() => setPanel("updates")}
          login={login}
        />
      )}
      {panel && <div className="shade" onClick={close} />}
      <aside
        role="dialog"
        aria-modal="true"
        hidden={!panel}
        aria-label={panel ? labels[panel] : undefined}
        inert={!!busy}
      >
        <div className="panel-header">
          <h2>{panel === "sessions" && windows.splitNext ? "오른쪽 창 선택" : panel && labels[panel]}</h2>
          <button className="icon" aria-label="닫기" onClick={close}>
            <X />
          </button>
        </div>
        <div className="panel-content" key={guest ? "vm" : "home"}>
          {panel === "sessions" && guest && (
            <>
              {!guest.recovery && (
                <div className="buttons">
                  <button className="primary" onClick={() => terminal()}>
                    <Plus />새 터미널
                  </button>
                  {guest.distro === "debian" && (
                    <button className="secondary" disabled={!guiReady(guest)} onClick={() => openGui("foot")}>
                      <Monitor />
                      Foot
                    </button>
                  )}
                </div>
              )}
              {!guest.recovery && (
                <>
                  <button className="item" onClick={preview}>
                    <span>
                      <AppWindow />웹 미리보기
                    </span>
                    <Plus />
                  </button>
                  {link("tools", <Box />)}
                </>
              )}
              <h3>열린 창 · {windows.tabs.length}</h3>
              {windows.tabs.map((t) => (
                <div key={t.id} className="session">
                  <button
                    disabled={windows.splitNext && t.id === windows.focus}
                    onClick={() => {
                      dispatch({ type: "show", id: t.id })
                      setPanel(undefined)
                    }}
                  >
                    <TabIcon kind={t.kind} />
                    <span>{t.title}</span>
                    {t.ended ? <small>종료</small> : t.id === windows.focus ? <Check /> : null}
                  </button>
                  {!guest.recovery && (
                    <button className="icon" aria-label={t.title + " 종료"} onClick={() => closeTab(t.id)}>
                      <X />
                    </button>
                  )}
                </div>
              ))}
              <Note>다른 창을 선택해도 현재 세션은 계속 실행됩니다.</Note>
            </>
          )}
          {guest && !guest.recovery && (
            <div className="stack" hidden={panel !== "files"}>
              <Files
                guest={guest}
                active={panel === "files"}
                run={run}
                error={alert}
                blocked={blocked}
                project={project}
                choose={setProject}
              />
            </div>
          )}
          {panel === "tools" && guest && (
            <Tools
              guest={guest}
              run={run}
              blocked={blocked}
              online={online && !!auth}
              project={project}
              choose={(p) => {
                setProject(p)
                notify("작업 위치 선택 완료")
              }}
              launch={launch}
              openGui={openGui}
            />
          )}
          {panel === "power" && guest && (
            <>
              <button className="secondary" onClick={() => run("동기화", save)}>
                <Save />
                지금 저장
              </button>
              <Note>열린 파일을 먼저 저장하세요. 종료하면 실행 중인 프로그램과 세션이 닫힙니다.</Note>
              <button className="primary" onClick={() => run("종료", shutdown)}>
                <Power />
                저장 후 종료
              </button>
            </>
          )}
          {panel === "network" && (
            <>
              <Row name="연결 상태">
                {online ? (net ? "연결됨" : auth ? "인증됨" : "연결 전") : "오프라인"}
              </Row>
              <Row name="Wisp v1">wss://{location.host}/wisp/</Row>
              {guest ? (
                <Note>연결 모드 변경은 저장 후 다시 시작할 때 적용됩니다.</Note>
              ) : (
                <Switch checked={online} onChange={(v) => void mode(v).catch((e) => alert(text(e)))}>
                  온라인으로 부팅
                </Switch>
              )}
              {online && (
                <>
                  <Note>
                    개인 중계만 사용합니다. 중계에서 목적지와 평문 HTTP 내용을 볼 수 있습니다. 재인증 후
                    앱에서 새 연결을 여세요.
                  </Note>
                  {auth && <Row name="세션 만료">{date(auth.expiresAt)}</Row>}
                  {login && (
                    <a
                      className="secondary"
                      href="/auth/login"
                      target={guest ? "_blank" : "_self"}
                      rel="noopener"
                    >
                      소유자 로그인
                      <ArrowUpRight />
                    </a>
                  )}
                  <button
                    className="secondary"
                    onClick={() =>
                      run("인증 확인", async () => {
                        await authenticate()
                        notify("소유자 인증 완료")
                      })
                    }
                  >
                    세션 확인
                  </button>
                  {auth && (
                    <button
                      className="secondary"
                      onClick={() =>
                        run("로그아웃", async () => {
                          await logout(auth)
                          setAuth(undefined)
                          setNet(false)
                          setLogin(true)
                        })
                      }
                    >
                      로그아웃
                    </button>
                  )}
                </>
              )}
            </>
          )}
          {panel === "settings" && (
            <>
              {link("updates", <RefreshCw />, updateStatus ?? versionLabel(version))}
              {link("network", <Globe2 />)}
              {guest && !guest.recovery && <UsagePanel {...live} />}
              <h3>{names[distro]} 실행 환경</h3>
              <ResourceFields {...fields} />
              <Note>
                {guest
                  ? "저장 후 종료하면 자원을 변경할 수 있습니다."
                  : "다음 부팅에 적용합니다. 이미 확장한 디스크는 축소할 수 없습니다."}
              </Note>
              <Row name="커널">unkernel {__SDK__}</Row>
              {guest && s.active && (
                <Diagnostics
                  guest={guest}
                  release={s.active.release}
                  reading={live.usage}
                  run={run}
                  error={alert}
                  checks={s.checks?.[s.active.disk] ?? {}}
                />
              )}
              <h3>
                <HardDrive />
                기기 저장 공간
              </h3>
              <Row name="사이트 사용량">
                {bytes(usage?.usage ?? 0)} / {bytes(usage?.quota ?? 0)}
              </Row>
              <Note>
                사이트 데이터 삭제나 앱 제거 시 파일을 잃을 수 있습니다. 프로젝트를 자주 내보내세요.
              </Note>
              {typeof navigator.storage?.persist === "function" && (
                <button
                  className="secondary"
                  onClick={() =>
                    run("저장 공간 유지 요청", async () =>
                      notify(
                        (await navigator.storage.persist())
                          ? "영구 저장 허용 · 별도 백업 권장"
                          : "영구 저장이 허용되지 않았습니다.",
                      ),
                    )
                  }
                >
                  영구 저장 요청
                </button>
              )}
              {selected && s.active && (
                <>
                  <h3>{names[distro]} 전체 디스크</h3>
                  <Note warn>
                    모든 작업을 저장하고 종료하세요. 전체 백업은 Docker를 중지합니다. SSH 키와 Codex 계정
                    정보가 포함될 수 있으며 암호화되지 않습니다.
                  </Note>
                  {guest ? (
                    <button
                      className="secondary"
                      disabled={guest.recovery || blocked}
                      onClick={() =>
                        run("전체 백업 준비", async () => setArchive(await backup(guest.vm, s.active!)))
                      }
                    >
                      <Download />
                      전체 백업 준비
                    </button>
                  ) : (
                    <>
                      <input
                        hidden
                        ref={restoreInput}
                        type="file"
                        accept=".gz,.kwsparse"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          e.target.value = ""
                          if (!file || !current || !s.active) return
                          if (!file.name.startsWith("padux-" + current.components[distro] + "-")) {
                            alert(
                              "현재 " +
                                names[distro] +
                                " 이미지 버전과 일치하는 Padux 백업 파일을 선택하세요.",
                            )
                            return
                          }
                          void run("복원", () => apply(s.active!, current, file))
                        }}
                      />
                      <button className="secondary" onClick={() => restoreInput.current?.click()}>
                        <Upload />새 디스크로 복원
                      </button>
                    </>
                  )}
                  {archive && <SaveFile file={archive} error={alert} clear={() => setArchive(undefined)} />}
                </>
              )}
            </>
          )}
          {panel === "updates" && (
            <>
              <Row name="현재 버전">{productName(version)}</Row>
              {s.github !== undefined && (
                <Row name="GitHub 릴리스">{s.github ? productName(s.github.version) : "확인 불가"}</Row>
              )}
              {hostUpdate && (
                <Note>
                  {s.github?.ready
                    ? "호스트에서 ./install.sh --update 실행 후 서버를 다시 시작하고 업데이트를 확인하세요."
                    : "GitHub에서 설치 파일을 준비 중입니다. 잠시 후 다시 확인하세요."}
                </Note>
              )}
              <Row name="마지막 확인">{date(s.checked)}</Row>
              {s.last && (
                <Row name="마지막 작업">
                  {s.last.stage} {s.last.ok ? "완료" : "실패"}
                </Row>
              )}
              <button className="secondary" disabled={!online} onClick={() => run("업데이트 확인", check)}>
                <RefreshCw />
                {s.last?.ok === false ? "다시 시도" : "업데이트 확인"}
              </button>
              {!online && <Note>온라인 모드에서 업데이트를 확인할 수 있습니다.</Note>}
              {current &&
                Object.entries(current.components).map(([k, v]) => (
                  <Row key={k} name={k}>
                    {v}
                  </Row>
                ))}
              {current && proposed && showPending && (
                <>
                  <h3>{productName(proposed.version)}</h3>
                  {proposed.summary !== productName(proposed.version) &&
                    proposed.summary !== versionLabel(proposed.version) && <Note>{proposed.summary}</Note>}
                  <Row name="다운로드">{sizes ? bytes(sizes.download) : "계산 중"}</Row>
                  <Row name="필요 공간 · 디스크 사본 포함">
                    {sizes ? bytes(sizes.download + sizes.copy + 8 * 1024 * 1024) : "계산 중"}
                  </Row>
                  {s.staged?.number === proposed.number ? (
                    <button
                      className="primary"
                      onClick={() => run("업데이트 적용", () => apply(s.active!, proposed))}
                    >
                      저장 후 재시작
                    </button>
                  ) : (
                    <button
                      className="primary"
                      disabled={!online || !sizes}
                      onClick={() => run("다운로드", () => prepare(proposed))}
                    >
                      <Download />
                      업데이트 준비 · 재시작 필요
                    </button>
                  )}
                </>
              )}
              {current && !guest && (
                <button
                  className="secondary"
                  disabled={!online}
                  onClick={() =>
                    run("설치 복구", async () => {
                      setState(await stage(current, progress, s.active, "repair"))
                      notify("설치 파일 검증 완료")
                    })
                  }
                >
                  설치 파일 복구
                </button>
              )}
              {s.previous && s.active && (
                <>
                  <Note warn>
                    최근 작업을 먼저 내보내세요. 이전 조합으로 복구해도 현재 디스크는 보존됩니다.
                  </Note>
                  <button
                    className="secondary"
                    disabled={!!guest}
                    onClick={() =>
                      run("이전 버전 확인", async () => {
                        await rollback(s.active!)
                        location.reload()
                      })
                    }
                  >
                    <RotateCcw />
                    이전 버전으로 복구 · {versionLabel(s.previous.release.version)}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </aside>
      {(error || message) && (
        <div className={"toast " + (error ? "failed" : "")} role={error ? "alert" : "status"}>
          {error || message}
          <button
            className="icon"
            aria-label="알림 닫기"
            onClick={() => {
              setError("")
              setMessage("")
            }}
          >
            <X />
          </button>
        </div>
      )}
      {busy && (
        <div className="busy" role="status">
          <div>
            <LoaderCircle className="animate-spin" />
            {busy.label}
            {busy.percent !== undefined && (
              <>
                <progress max="100" value={busy.percent} />
                <small>{busy.percent}%</small>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
