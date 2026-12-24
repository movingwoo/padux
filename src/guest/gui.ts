import { createStreamLink, createWland, type Wland, type ViewWindow, type HandleSource } from "wland/client"
import type { ShmFile, WorkerKernel } from "unkernel/web"
import wasm from "wland/wland.wasm?url"
import { deadline } from "./linux.ts"

export interface GuiRect {
  x: number
  width: number
  height: number
}
export async function desktop(
  vm: WorkerKernel,
  container: HTMLElement,
  change: (wl: Wland) => void,
  error: (message: string) => void,
) {
  const shm = vm.shm!
  const buffers: HandleSource<ShmFile> = {
    open: (h) => {
      if (!("id" in h)) throw Error("kwshm 버퍼 필요")
      return shm.openId(h.id)
    },
    view(file, offset, length) {
      try {
        return file.inPlace ? file.views(offset, length) : null
      } catch {
        return null
      }
    },
    async read(file, offset, dst) {
      dst.set(await file.read(offset, dst.length))
    },
    close(file) {
      void file.close()
    },
  }
  const connected = Promise.withResolvers<void>()
  const entries = new Map<string, ViewWindow>()
  const sizes = new Map<string, string>()
  const link = createStreamLink(vm.vsock!.listen(1023))
  let disposed = false
  const wl = await createWland({
    container,
    link,
    buffers,
    wasm,
    autoFocus: false,
    decorations: "server",
    manageDisplay: false,
    shortcuts: false,
    interactive: () => true,
    dnd: false,
    clipboard: false,
    scale: 1,
    onEvent(event) {
      if (event.type === "open") connected.resolve()
      if (event.type === "error") error(event.detail)
    },
    mount(win) {
      entries.set(win.key, win)
      container.append(win.element)
    },
    unmount(win) {
      entries.delete(win.key)
      sizes.delete(win.key)
      win.element.remove()
    },
    onWindowsChange() {
      queueMicrotask(() => {
        if (!disposed) change(wl)
      })
    },
  }).catch((e) => {
    link.close()
    throw e
  })
  function dispose() {
    if (disposed) return
    disposed = true
    wl.dispose()
    entries.clear()
  }
  void vm.exited.then(dispose)
  return {
    wl,
    dispose,
    connected: connected.promise,
    arrange(rects: Map<string, GuiRect>, focused: string) {
      if (disposed) return
      for (const [key, win] of entries) {
        const rect = rects.get(key)
        const style = win.element.style
        style.display = rect ? "" : "none"
        wl.engine.setVisible(win.conn, win.surface, !!rect)
        if (!rect) continue
        const { width, height, x } = rect
        style.left = x + "px"
        style.top = "0px"
        style.zIndex = focused === key ? "2" : "1"
        wl.engine.setWindowPosition(win.conn, win.surface, x, 0)
        const size = width + "x" + height
        if (width > 0 && height > 0 && sizes.get(key) !== size) {
          sizes.set(key, size)
          wl.engine.requestResize(win.conn, win.surface, width, height)
        }
      }
      const win = entries.get(focused)
      if (win) wl.input.focus(win.conn, win.surface)
      else wl.input.blur()
    },
  }
}
export type Desktop = Awaited<ReturnType<typeof desktop>>
export async function checkGui(vm: WorkerKernel, gui: Desktop) {
  const relay = await vm.spawn("sh", [
    "-ec",
    `
    export XDG_RUNTIME_DIR=$(mktemp -d)
    exec /usr/lib/kw/wlandr --link vsock:2:1023 --buffers kwshm --display padux-trial
  `,
  ])
  void relay.output.pipeTo(new WritableStream()).catch(() => {})
  try {
    await deadline(gui.connected, 20000, "Wayland 연결")
  } finally {
    await relay.close()
  }
}
