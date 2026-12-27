import { distros, imageSizes, names, versions, type Distro } from "../core/resources.ts"
import { ResourceFields, type AllocationProps } from "./Resources.tsx"
import {
  ArrowRight,
  Check,
  ChevronRight,
  Mountain,
  Orbit,
  Globe2,
  HardDrive,
  Layers,
  LockKeyhole,
  WifiOff,
} from "lucide-react"
import { bytes } from "../core/install.ts"
import { slotFor, type State } from "../core/state.ts"
import { versionLabel } from "../core/version.ts"
import { Note } from "./shared.tsx"

function Chip() {
  return (
    <svg className="chip" viewBox="0 0 460 360" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="slab" x2=".85" y2=".8">
          <stop stopColor="#51404e" />
          <stop offset="1" stopColor="#202331" />
        </linearGradient>
        <linearGradient id="glow" x1="0" x2="1" y2=".3">
          <stop stopColor="#ad182d" />
          <stop offset=".52" stopColor="#ff686c" />
          <stop offset="1" stopColor="#bd1c35" />
        </linearGradient>
        <linearGradient id="top" x1=".1" x2=".9" y2="1">
          <stop stopColor="#ff8480" />
          <stop offset="1" stopColor="#ef233c" />
        </linearGradient>
        <pattern id="grid" width="56" height="28" patternUnits="userSpaceOnUse">
          <path d="M0 14 28 0l28 14-28 14z" stroke="#d99ba7" strokeOpacity=".16" strokeWidth=".8" />
          <circle cx="28" cy="0" r="1.4" fill="#be8c9e" fillOpacity=".45" />
        </pattern>
        <radialGradient id="fade">
          <stop offset=".2" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="mask">
          <ellipse cx="230" cy="180" rx="265" ry="193" fill="url(#fade)" />
        </mask>
      </defs>
      <g mask="url(#mask)">
        <rect width="460" height="360" fill="url(#grid)" />
        <path
          stroke="#9995ca"
          strokeWidth="1.3"
          d="m268 217 84 42v28l84 42M170 162l-84-42H30L2 106m282 66 84-42h28l84-42"
        />
        <path
          stroke="var(--accent)"
          strokeWidth="1.3"
          d="m200 211-56 28H88l-84 42m252-128 112-56V69l56-28M185 159l-56-28V75L45 33m263 165 56 28h56l56 28"
        />
      </g>
      {[
        [88, 239],
        [368, 97],
        [129, 131],
        [364, 226],
        [352, 259],
        [86, 120],
        [368, 130],
      ].map(([x, y], i) => (
        <g key={x + "," + y} fill={i < 4 ? "var(--accent)" : "#bbb6ea"}>
          <circle cx={x} cy={y} r="8" opacity=".1" />
          <circle cx={x} cy={y} r="2.6" />
        </g>
      ))}
      <ellipse cx="230" cy="236" rx="154" ry="74" fill="#000" opacity=".18" />
      {[76, 38, 0].map((y) => (
        <g key={y} transform={`translate(230 ${136 + y})`}>
          <path
            d="m-122 0v14q0 6 8 10l104 52q10 5 20 0l104-52q8-4 8-10V0"
            stroke={y ? "#785769" : "var(--accent)"}
            fill={y ? "#24202d" : "url(#glow)"}
          />
          <path
            d="m-114-8 104-52q10-5 20 0l104 52q16 8 0 16L10 60q-10 5-20 0L-114 8q-16-8 0-16Z"
            fill={y ? "url(#slab)" : "url(#top)"}
            stroke={y ? "#a67c8b" : "#ffb5af"}
            strokeWidth="1.4"
          />
          {y !== 0 &&
            [23, 32, 41].map((x) => (
              <circle key={x} cx={x} cy={76 - x / 2} r="2" fill={x === 23 ? "var(--accent)" : "#896978"} />
            ))}
        </g>
      ))}
      <path
        d="m183 128 33 1 1 18m14-5 31-16"
        stroke="#3d0e1b"
        strokeWidth="8"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  )
}
type Props = {
  state: State
  online: boolean
  problems: string[]
  usage?: StorageEstimate
  setMode: (mode: boolean) => void
  start: () => void
  distro: Distro
  pick: (distro: Distro) => void
  fields: AllocationProps
  login: boolean
  pending: boolean
  obscured: boolean
  updates: () => void
}
export function Home({
  state: s,
  online,
  problems,
  usage,
  setMode,
  start,
  distro,
  pick,
  fields,
  login,
  pending,
  obscured,
  updates,
}: Props) {
  const ready = !!slotFor(s.active, distro)
  const free = usage?.quota !== undefined ? bytes(usage.quota - (usage.usage || 0)) : "확인 중"
  return (
    <main className="home" inert={obscured} aria-hidden={obscured}>
      <div className="hero">
        <div className="device">
          <div className="eyebrow">
            <span className="dot" />
            PADUX <i /> ARM64
          </div>
          <Chip />
          <div className="device-label">
            <span>
              {names[distro]} {versions[distro]}
            </span>
            <span>
              <HardDrive />
              {free} 여유
            </span>
          </div>
        </div>
        <div className="setup">
          <div className="eyebrow">
            <Layers /> {ready ? "WORKSPACE" : "SETUP"}
          </div>
          <h1>
            {names[distro]} {ready ? "작업 공간" : "설치"}
          </h1>
          <div className="distros" role="group" aria-label="Linux 배포판">
            {distros.map((d) => (
              <button
                key={d}
                aria-label={names[d]}
                aria-pressed={distro === d}
                disabled={pending}
                onClick={() => pick(d)}
              >
                {d === "alpine" ? <Mountain /> : <Orbit />}
                <span>
                  {names[d]}
                  <small>
                    {versions[d]}
                    {slotFor(s.active, d) ? " · 설치됨" : ""}
                  </small>
                </span>
              </button>
            ))}
          </div>
          <ResourceFields {...fields} />
          <div className="disk-hint">
            {ready ? "디스크는 확장 후 축소할 수 없습니다." : "배포판마다 독립 디스크를 사용합니다."}
            <span> · {free} 여유</span>
          </div>
          <div className="segmented">
            <button aria-pressed={!online} onClick={() => setMode(false)}>
              <WifiOff />
              오프라인
            </button>
            <button aria-pressed={online} onClick={() => setMode(true)}>
              <Globe2 />
              온라인
            </button>
          </div>
          <p className="hint">
            {online
              ? "개인 중계 인증 후 게스트 인터넷을 연결합니다."
              : ready
                ? "외부 연결 없이 로컬 디스크로 부팅합니다."
                : s.active
                  ? names[distro] + " 이미지 " + bytes(imageSizes[distro]) + "를 추가로 받습니다."
                  : "최초 설치 시 약 " +
                    Math.ceil(imageSizes[distro] / 1048576 + 17) +
                    " MiB를 다운로드합니다."}
          </p>
          {problems.length > 0 && <Note warn>{problems.join(" · ")}</Note>}
          {login && online ? (
            <a className="primary" href="/auth/login">
              <LockKeyhole />
              개인 중계 로그인
            </a>
          ) : (
            <button className="primary" disabled={!!problems.length || pending} onClick={start}>
              {pending ? "환경 확인 중" : ready ? "시작하기" : "설치하고 시작"}
              <ArrowRight />
            </button>
          )}
          {ready && (
            <button onClick={updates} className="simple">
              <Check />
              {s.pending ? "업데이트 가능 · " + versionLabel(s.pending.version) : "오프라인 설치 완료"}
              <ChevronRight />
            </button>
          )}
        </div>
      </div>
      <div className="footnote">
        {matchMedia("(display-mode: standalone)").matches
          ? "홈 화면 앱"
          : "Safari에서는 공유 메뉴의 ‘홈 화면에 추가’ 후 설치하세요."}
      </div>
    </main>
  )
}
