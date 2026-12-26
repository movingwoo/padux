import type { Program } from "../guest/programs.ts"
export type Tab = {
  id: string
  title: string
  kind?: "gui" | "preview"
  cwd?: string
  file?: string
  args?: string[]
  ended?: boolean
  task?: Program
}
export interface Layout {
  tabs: Tab[]
  slots: string[]
  focus: string
  splitNext: boolean
  ratio: number
}
export const initial: Layout = { tabs: [], slots: [], focus: "", splitNext: false, ratio: 0.5 }
export type Action =
  | { type: "show"; id: string }
  | { type: "open"; tab: Tab }
  | { type: "title"; id: string; title: string }
  | { type: "end" | "remove" | "focus"; id: string }
  | { type: "windows"; windows: Tab[] }
  | { type: "ratio"; value: number }
  | { type: "split" | "single" | "swap" | "cancel" }

export function layout(s: Layout, a: Action): Layout {
  switch (a.type) {
    case "focus":
      return s.slots.includes(a.id) ? { ...s, focus: a.id } : s
    case "show": {
      if (!s.tabs.some((t) => t.id === a.id)) return s
      const slots =
        s.splitNext && s.focus && s.focus !== a.id
          ? [s.focus, a.id]
          : s.slots.includes(a.id)
            ? s.slots
            : s.slots.length === 2
              ? s.slots.map((id) => (id === s.focus ? a.id : id))
              : [a.id]
      return { ...s, slots, focus: a.id, splitNext: false }
    }
    case "open":
      return layout({ ...s, tabs: [...s.tabs, a.tab] }, { type: "show", id: a.tab.id })
    case "title":
      return { ...s, tabs: s.tabs.map((t) => (t.id === a.id ? { ...t, title: a.title } : t)) }
    case "end":
      return { ...s, tabs: s.tabs.map((t) => (t.id === a.id ? { ...t, ended: true } : t)) }
    case "remove": {
      const tabs = s.tabs.filter((t) => t.id !== a.id)
      const slots = s.slots.filter((id) => id !== a.id)
      if (!slots.length && tabs.length) slots.push(tabs[tabs.length - 1].id)
      return {
        ...s,
        tabs,
        slots,
        focus: slots.includes(s.focus) ? s.focus : (slots[0] ?? ""),
        splitNext: false,
      }
    }
    case "windows": {
      let next = s
      for (const t of s.tabs)
        if (t.kind === "gui" && !a.windows.some((w) => w.id === t.id))
          next = layout(next, { type: "remove", id: t.id })
      for (const win of a.windows) {
        const tab = next.tabs.find((t) => t.id === win.id)
        if (!tab) next = layout(next, { type: "open", tab: win })
        else if (tab.title !== win.title)
          next = { ...next, tabs: next.tabs.map((t) => (t.id === win.id ? win : t)) }
      }
      return next
    }
    case "single":
      return { ...s, slots: s.focus ? [s.focus] : [], splitNext: false }
    case "split":
      return { ...s, splitNext: !!s.focus }
    case "cancel":
      return { ...s, splitNext: false }
    case "swap":
      return { ...s, slots: [...s.slots].reverse() }
    case "ratio":
      return { ...s, ratio: Math.min(0.72, Math.max(0.28, a.value)) }
  }
}
export const visible = (s: Layout, width: number) => (width < 720 && s.focus ? [s.focus] : s.slots)
