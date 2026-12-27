import { lstatSync } from "node:fs"
import { createInterface } from "node:readline"
import { Writable } from "node:stream"
import { relayPassword, savePassword } from "../relay/credentials.ts"
import { contact, whileStopped } from "./control.ts"

// The terminal edits the line in raw mode. Discard every redraw, including pasted text.
async function readPassword() {
  const input = process.stdin
  const output = new Writable({
    write(_chunk, _encoding, done) {
      done()
    },
  })
  const lines = createInterface({
    input,
    output,
    terminal: !!input.isTTY,
    historySize: 0,
    crlfDelay: Infinity,
  })
  lines.on("SIGINT", () => lines.close())
  const iterator = lines[Symbol.asyncIterator]()
  async function prompt(label: string) {
    if (input.isTTY) process.stderr.write(label + " ")
    const line = await iterator.next()
    if (input.isTTY) process.stderr.write("\n")
    if (line.done) throw Error("중계 비밀번호를 두 번 입력하세요. 설정을 취소했습니다.")
    return line.value
  }
  try {
    const password = await prompt("새 중계 비밀번호")
    if (password !== (await prompt("비밀번호 다시 입력"))) throw Error("비밀번호가 일치하지 않습니다.")
    return password
  } finally {
    lines.close()
  }
}

export async function configurePassword(replace = false) {
  if (!replace && lstatSync(".local/wisp.password", { throwIfNoEntry: false })) {
    if (!(await contact())) await whileStopped(() => relayPassword(".local"))
    return
  }
  if (await contact()) throw Error("비밀번호 변경 전 ./stop.sh로 서버를 중지하세요.")
  const password = await readPassword()
  await whileStopped(() => savePassword(".local", password, replace))
  console.log("중계 비밀번호 설정 완료")
}
