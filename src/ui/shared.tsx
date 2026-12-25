import { AppWindow, Download, Monitor, Share, SquareTerminal, AlertTriangle, Check, X } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import { bytes } from "../core/install.ts"
import type { Tab } from "./layout.ts"

export function TabIcon({ kind }: Pick<Tab, "kind">) {
  return kind === "preview" ? <AppWindow /> : kind === "gui" ? <Monitor /> : <SquareTerminal />
}

export type Run = (label: string, work: () => Promise<void>) => Promise<void>
export type Panel = "sessions" | "files" | "settings" | "tools" | "updates" | "power" | "network"
export const labels: Record<Panel, string> = {
  sessions: "세션",
  files: "파일",
  settings: "설정",
  tools: "개발 도구",
  updates: "업데이트",
  power: "저장 및 종료",
  network: "개인 중계",
}
export function Note({ children, warn = false }: { children: ReactNode; warn?: boolean }) {
  return (
    <div className={warn ? "note warning" : "note"}>
      {warn && <AlertTriangle />}
      <div>{children}</div>
    </div>
  )
}
export function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="row">
      <span>{name}</span>
      <strong>{children}</strong>
    </div>
  )
}
export function Switch({
  checked,
  onChange,
  children,
  disabled = false,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  children: ReactNode
  disabled?: boolean
}) {
  return (
    <button
      className="toggle"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span>{children}</span>
      <i>{checked && <Check />}</i>
    </button>
  )
}
export function SaveFile({
  file,
  error,
  clear,
}: {
  file: File
  error: (e: string) => void
  clear: () => void
}) {
  const [url, setUrl] = useState("")
  useEffect(() => {
    const url = URL.createObjectURL(file)
    setUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  const canShare = navigator.canShare?.({ files: [file] })
  return (
    <div className="box">
      <div className="flex items-center justify-between gap-2">
        <div className="break-all">
          {file.name} · {bytes(file.size)}
        </div>
        <button className="icon" aria-label="준비 파일 닫기" onClick={clear}>
          <X />
        </button>
      </div>
      <div className="buttons">
        {canShare && (
          <button
            className="secondary"
            onClick={() =>
              navigator.share({ files: [file] }).catch((e) => {
                if (e.name !== "AbortError") error(String(e))
              })
            }
          >
            <Share />
            파일에 저장
          </button>
        )}
        <a className="secondary" download={file.name} href={url}>
          <Download />
          다운로드
        </a>
      </div>
    </div>
  )
}
