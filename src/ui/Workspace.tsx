import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type RefObject } from "react"
import {
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ChevronsLeftRight,
  Maximize2,
  Plus,
  Keyboard,
  ChevronDown,
  X,
} from "lucide-react"
import { desktop, type Desktop, type GuiRect } from "../guest/gui.ts"
import { guiReady, type Guest } from "../guest/linux.ts"
import { visible, type Layout, type Action, type Tab } from "./layout.ts"
import { Terminal, type Control } from "./Terminal.tsx"
import { Preview } from "./Preview.tsx"
import { TabIcon } from "./shared.tsx"

type Props = {
  guest: Guest
  layout: Layout
  dispatch: Dispatch<Action>
  gui: RefObject<Desktop | undefined>
  result: (tab: Tab, ok: boolean) => void
  error: (e: string) => void
  active: boolean
  close: (id: string) => void
  launcher: () => void
}
const extras = [
  ["Esc", "\x1b"],
  ["Tab", "\t"],
  ["/", "/"],
  ["-", "-"],
  ["|", "|"],
  ["~", "~"],
  [ArrowLeft, "\x1b[D"],
  [ArrowDown, "\x1b[B"],
  [ArrowUp, "\x1b[A"],
  [ArrowRight, "\x1b[C"],
] as const

export function Workspace({
  guest,
  layout: s,
  dispatch,
  gui,
  error,
  active,
  close,
  launcher,
  result,
}: Props) {
  const root = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const controls = useRef(new Map<string, Control>())
  const [ctrl, setCtrl] = useState(false)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  const slots = visible(s, size.w)
  const split = slots.length === 2
  const left = split ? Math.round((size.w - 10) * s.ratio) : size.w
  const current = s.tabs.find((t) => t.id === s.focus)
  const [guiMounted, setGuiMounted] = useState(false)
  useLayoutEffect(() => {
    const resize = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = root.current!
      setSize({ w, h })
    })
    resize.observe(root.current!)
    return () => resize.disconnect()
  }, [])
  useEffect(() => {
    if (!guiReady(guest)) return
    let disposed = false
    void desktop(
      guest.vm,
      screen.current!,
      (wl) => {
        if (disposed) return
        dispatch({
          type: "windows",
          windows: wl
            .windows()
            .map((w) => ({ id: w.key, title: w.title || w.appId || "Wayland", kind: "gui" })),
        })
      },
      error,
    )
      .then((w) => {
        if (disposed) {
          w.dispose()
          return
        }
        gui.current = w
        setGuiMounted(true)
      })
      .catch((e) => error(String(e)))
    return () => {
      disposed = true
      gui.current?.dispose()
      gui.current = undefined
    }
  }, [guest])
  useLayoutEffect(() => {
    const rects = new Map<string, GuiRect>()
    slots.forEach((id, index) => {
      rects.set(id, {
        x: index ? left + 10 : 0,
        width: index ? size.w - left - 10 : left,
        height: size.h - 42,
      })
    })
    gui.current?.arrange(rects, active ? s.focus : "")
    if (active && s.focus) controls.current.get(s.focus)?.focus()
  }, [size, s.slots, s.focus, active, guiMounted, left])
  useEffect(() => setCtrl(false), [s.focus])
  function modify(data: string) {
    if (ctrl && data.length === 1) {
      setCtrl(false)
      const n = data.toUpperCase().charCodeAt(0)
      if (n >= 64 && n <= 95) return String.fromCharCode(n - 64)
      if (data === " ") return "\x00"
    }
    return data
  }
  const focus = (id: string) => {
    dispatch({ type: "focus", id })
  }
  return (
    <>
      <main className="workspace" ref={root} inert={!active}>
        {!s.tabs.length && (
          <button className="primary center-action" onClick={launcher}>
            <Plus />새 세션 열기
          </button>
        )}
        {s.tabs.map((tab) => {
          const index = slots.indexOf(tab.id),
            show = index !== -1,
            focused = s.focus === tab.id
          return (
            <section
              key={tab.id}
              className={"pane " + (focused ? "focused" : "")}
              hidden={!show}
              data-pane={tab.id}
              onPointerDownCapture={() => focus(tab.id)}
              style={{ left: index > 0 ? left + 10 : 0, width: index > 0 ? size.w - left - 10 : left }}
            >
              <div className="tab">
                <button
                  className="title"
                  onClick={() => {
                    focus(tab.id)
                    launcher()
                  }}
                >
                  <TabIcon kind={tab.kind} />
                  <span>{tab.title}</span>
                  {tab.ended && <small>종료</small>}
                  <ChevronDown />
                </button>
                {split && (
                  <button
                    className="icon"
                    aria-label="이 창만 표시"
                    onClick={() => {
                      focus(tab.id)
                      dispatch({ type: "single" })
                    }}
                  >
                    <Maximize2 />
                  </button>
                )}
                {!guest.recovery && (
                  <button className="icon" aria-label="창 닫기" onClick={() => close(tab.id)}>
                    <X />
                  </button>
                )}
              </div>
              {tab.kind === "preview" && (
                <Preview
                  guest={guest}
                  focus={() => focus(tab.id)}
                  active={active && show}
                  title={(title) => dispatch({ type: "title", id: tab.id, title })}
                />
              )}
              {!tab.kind && (
                <Terminal
                  guest={guest}
                  tab={tab}
                  active={active && focused}
                  show={show}
                  onEnd={(ok) => {
                    dispatch({ type: "end", id: tab.id })
                    result(tab, ok)
                  }}
                  control={(control) => {
                    if (control) controls.current.set(tab.id, control)
                    else controls.current.delete(tab.id)
                  }}
                  modify={modify}
                  error={error}
                />
              )}
            </section>
          )
        })}
        <div
          ref={screen}
          className="wayland"
          onPointerDownCapture={(e) => {
            const id = (e.target as HTMLElement).closest<HTMLElement>("[data-wland-window]")?.dataset
              .wlandWindow
            if (id) focus(id)
          }}
        />
        {split && (
          <div
            className="divider"
            role="separator"
            tabIndex={0}
            aria-label="분할 비율"
            aria-orientation="vertical"
            aria-valuenow={Math.round(s.ratio * 100)}
            style={{ left: left - 7 }}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                dispatch({
                  type: "ratio",
                  value: (e.clientX - root.current!.getBoundingClientRect().left) / size.w,
                })
            }}
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight"].includes(e.key))
                dispatch({ type: "ratio", value: s.ratio + (e.key === "ArrowLeft" ? -0.03 : 0.03) })
            }}
            onDoubleClick={() => dispatch({ type: "ratio", value: 0.5 })}
          >
            <ChevronsLeftRight />
          </div>
        )}
      </main>
      {current && !current.kind && !current.ended && (
        <div className="keys" onPointerDown={(e) => e.preventDefault()}>
          <button aria-label="키보드" onClick={() => controls.current.get(s.focus)?.focus()}>
            <Keyboard />
          </button>
          <button aria-pressed={ctrl} onClick={() => setCtrl(!ctrl)}>
            Ctrl
          </button>
          {extras.map(([Label, key], i) => (
            <button
              key={key}
              aria-label={typeof Label === "string" ? Label : ["왼쪽", "아래", "위", "오른쪽"][i - 6]}
              onClick={() => {
                const c = controls.current.get(s.focus)
                c?.input(key)
                c?.focus()
              }}
            >
              {typeof Label === "string" ? Label : <Label />}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
