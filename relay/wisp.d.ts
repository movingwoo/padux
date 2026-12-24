declare module "@mercuryworkshop/wisp-js/server" {
  export const logging: { set_level(n: number): void; NONE: number }
  export namespace server {
    const options: Record<string, unknown>
    class ServerConnection {
      constructor(ws: import("ws").WebSocket, path: string, opts: { wisp_version: number })
      setup(): Promise<void>
      run(): Promise<void>
      cleanup(): Promise<void>
      create_stream(id: number, type: number, hostname: string, port: number): void
      send_close_packet(id: number, reason: number): Promise<void>
    }
  }
}
