import { useEffect, useRef } from "react"
import { WTerm } from "@wterm/dom"
import type { Pty } from "unkernel/web"
import type { Guest } from "../guest/linux.ts"
import type { Tab } from "./layout.ts"

export type Control = { input: (data: string | Uint8Array) => void; focus: () => void }
type Props = {
  guest: Guest
  tab: Tab
  active: boolean
  show: boolean
  control: (c?: Control) => void
  onEnd: (ok: boolean) => void
  error: (message: string) => void
  modify: (key: string) => string
}

export function Terminal(props: Props) {
  const el = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  latest.current = props
  const term = useRef<WTerm | null>(null)
  const { tab, guest, show, active } = props
  useEffect(() => {
    let disposed = false,
      pty: Pty | undefined
    let unsubscribe: (() => void) | undefined
    const { vm, recovery } = guest
    const signal = tab.task ? guest.writeSignal : undefined
    function stopTask() {
      if (pty) void pty.close().catch(error)
    }
    function error(e: unknown) {
      if (!disposed) latest.current.error(String(e))
    }
    function input(data: string | Uint8Array) {
      if (disposed || !latest.current.active) return
      const output = typeof data === "string" ? latest.current.modify(data) : data
      if (recovery) vm.write(output)
      else if (pty) void pty.write(output).catch(error)
    }
    const terminal = new WTerm(el.current!, {
      autoResize: true,
      cursorBlink: true,
      scrollbackLines: 5000,
      onData: input,
      onBinary: input,
      onResize: (cols, rows) => {
        if (latest.current.show && cols && rows) {
          if (recovery) vm.resize(cols, rows)
          else pty?.resize(cols, rows)
        }
      },
    })
    term.current = terminal
    async function connect() {
      await document.fonts.ready
      if (disposed) return
      await terminal.init()
      if (disposed) {
        terminal.destroy()
        return
      }
      if (latest.current.show) terminal.fit()
      if (recovery) {
        terminal.write("복구 콘솔 · vsock 미지원\r\n")
        unsubscribe = vm.onOutput((b) => terminal.write(b))
        vm.write("\n")
      } else {
        pty = await vm.spawn(tab.file, tab.args, {
          signal,
          cwd: tab.cwd,
          cols: terminal.cols,
          rows: terminal.rows,
          term: "xterm-256color",
          env: { LANG: "C.UTF-8" },
        })
        if (disposed || signal?.aborted) {
          await pty.close()
          signal?.throwIfAborted()
          return
        }
        signal?.addEventListener("abort", stopTask, { once: true })
        pty.resize(terminal.cols, terminal.rows)
      }
      latest.current.control({
        input,
        focus: () => terminal.focus(),
      })
      if (latest.current.active) terminal.focus()
      if (pty) {
        await pty.output.pipeTo(
          new WritableStream({
            write(chunk) {
              if (!disposed) terminal.write(chunk)
            },
          }),
        )
        const status = await pty.ended
        if (!disposed) {
          terminal.write(
            "\r\n\x1b[90m[세션 종료" + (status.type === "exit" ? " · " + status.code : "") + "]\x1b[0m\r\n",
          )
          latest.current.onEnd(status.type === "exit" && status.code === 0)
        }
      }
    }
    void connect()
      .catch((e) => {
        error(e)
        if (!disposed) latest.current.onEnd(false)
      })
      .finally(() => signal?.removeEventListener("abort", stopTask))
    return () => {
      disposed = true
      latest.current.control()
      unsubscribe?.()
      void pty?.close().catch(() => {})
      terminal.destroy()
      term.current = null
    }
  }, [guest, tab.id])
  useEffect(() => {
    if (!term.current?.bridge) return
    term.current.setRenderingPaused(!show)
    if (show) term.current.fit()
    if (active) term.current.focus()
  }, [active, show])
  return <div ref={el} className="terminal" inert={!active && !show} />
}
