import { useEffect, useRef, useState } from "react"
import { FolderOpen, Files as FileIcon, Unplug, Copy, PackageOpen } from "lucide-react"
import type { Mount } from "unkernel/web"
import type { Guest } from "../guest/linux.ts"
import { sync } from "../guest/linux.ts"
import {
  Selection,
  copyProject,
  exportProject,
  nextName,
  mountAt,
  projectRoot,
  sensitive,
} from "../guest/files.ts"
import { bytes, space } from "../core/install.ts"
import { Note, SaveFile, type Run } from "./shared.tsx"

type Props = {
  guest: Guest
  active: boolean
  run: Run
  error: (m: string) => void
  blocked: boolean
  project: string
  choose: (path: string) => void
}
function List({ paths }: { paths: string[] }) {
  return (
    <details>
      <summary>선택 목록 · {paths.length.toLocaleString()}개</summary>
      <div className="listing">
        {paths.slice(0, 200).map((name) => (
          <div key={name}>
            {sensitive(name) ? "⚠ " : ""}
            {name}
          </div>
        ))}
        {paths.length > 200 && <p>외 {paths.length - 200}개</p>}
      </div>
    </details>
  )
}
export function Files({ guest, active, run, error, blocked, project, choose }: Props) {
  const vm = guest.vm
  const folder = useRef<HTMLInputElement>(null)
  const pick = useRef<HTMLInputElement>(null)
  const [fs, setFs] = useState<Selection>()
  const [mount, setMount] = useState<Mount>()
  const [name, setName] = useState("")
  const [path, setPath] = useState("")
  const [copied, setCopied] = useState("")
  const [copyRevision, setCopyRevision] = useState(0)
  useEffect(() => {
    setPath(project.slice(projectRoot.length + 1))
  }, [project])
  function select(input: HTMLInputElement) {
    const files = Array.from(input.files ?? [])
    input.value = ""
    if (files.length)
      void run("경로 확인", async () => {
        const next = new Selection(files, error)
        setName(await nextName(vm, next.folder || "가져온 파일"))
        setFs(next)
        setCopied("")
      })
  }
  function disconnect() {
    void run("연결 해제", async () => {
      await mount?.unmount()
      fs?.close()
      setFs(undefined)
      setMount(undefined)
    })
  }
  return (
    <>
      <h3>iPad에서 가져오기</h3>
      <input
        ref={folder}
        hidden
        type="file"
        multiple
        {...{ webkitdirectory: "" }}
        onChange={(e) => select(e.currentTarget)}
      />
      <input ref={pick} hidden type="file" multiple onChange={(e) => select(e.currentTarget)} />
      {!fs ? (
        <>
          <div className="buttons">
            <button className="secondary" onClick={() => folder.current?.click()}>
              <FolderOpen />
              폴더 열기
            </button>
            <button className="secondary" onClick={() => pick.current?.click()}>
              <FileIcon />
              파일 선택
            </button>
          </div>
          <Note>
            선택한 파일은 이 세션에서 읽기 전용으로 연결됩니다. iCloud나 외장 드라이브의 변경 사항은 다시
            선택해야 반영됩니다.
          </Note>
        </>
      ) : (
        <>
          <div className="box">
            <b>
              {fs.folder || "선택 파일"} · {bytes(fs.size)}
            </b>
            <List paths={fs.paths} />
            {!mount ? (
              <Note warn>
                연결하면 게스트 앱이 파일을 읽을 수 있습니다. Padux는 선택한 자료를 중계로 업로드하지
                않습니다.
              </Note>
            ) : (
              <code>{mountAt} · 읽기 전용</code>
            )}
            <div className="buttons">
              {!mount && (
                <button
                  className="secondary"
                  onClick={() =>
                    run("읽기 전용 연결", async () =>
                      setMount(await vm.mount(mountAt, fs, { readOnly: true })),
                    )
                  }
                >
                  연결
                </button>
              )}
              <button className="secondary" onClick={disconnect}>
                <Unplug />
                {mount ? "연결 해제" : "선택 취소"}
              </button>
            </div>
          </div>
          {mount && (
            <>
              <label>
                새 프로젝트 이름
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoCapitalize="off"
                  spellCheck={false}
                />
              </label>
              <button
                className="primary"
                disabled={blocked || !name}
                onClick={() =>
                  run("프로젝트 복사", async () => {
                    const proposal = await nextName(vm, name)
                    if (proposal !== name) {
                      setName(proposal)
                      throw Error("같은 이름이 있어 새 이름을 제안했습니다. 확인 후 다시 복사하세요.")
                    }
                    await space(fs.size)
                    const dest = await copyProject(vm, fs, name, guest.writeSignal)
                    await sync(vm)
                    choose(dest)
                    // A terminal may have moved the old project, freeing the same name.
                    setPath(name)
                    setCopyRevision((n) => n + 1)
                    setCopied(name)
                    setName(await nextName(vm, name))
                  })
                }
              >
                <Copy />
                작업 사본 만들기
              </button>
              <Note>Git 이력, 실행 권한, 심볼릭 링크 보존에는 git clone 또는 tar를 사용하세요.</Note>
            </>
          )}
        </>
      )}
      {copied && project === projectRoot + "/" + copied && (
        <Note>복사 완료 · 새 터미널의 작업 위치는 ~/Projects/{copied}입니다.</Note>
      )}
      <h3>Linux에서 내보내기</h3>
      <label>
        ~/Projects 아래 파일 또는 폴더
        <input
          value={path}
          placeholder="프로젝트/파일.txt"
          spellCheck={false}
          autoCapitalize="off"
          onChange={(e) => setPath(e.target.value)}
        />
      </label>
      {active && (
        <ExportActions key={copyRevision + ":" + path} path={path} guest={guest} run={run} error={error} />
      )}
    </>
  )
}

// Keep the read-only mount alive, but discard prepared bytes when the panel closes or the path changes.
function ExportActions({
  path,
  guest,
  run,
  error,
}: Pick<Props, "guest" | "run" | "error"> & { path: string }) {
  const [output, setOutput] = useState<Awaited<ReturnType<typeof exportProject>>>()
  return (
    <>
      <button
        className="secondary"
        disabled={!path}
        onClick={() =>
          run("내보낼 파일 준비", async () => {
            setOutput(undefined)
            setOutput(await exportProject(guest.vm, path))
          })
        }
      >
        <PackageOpen />
        내보내기 준비
      </button>
      {output && (
        <>
          <Note>
            <div className="break-all">~/Projects/{path}</div>
            준비 시각 · {new Date(output.file.lastModified).toLocaleString("ko-KR")}
          </Note>
          <List paths={output.list} />
          <Note warn={output.warning}>
            {output.warning
              ? "민감할 수 있는 파일이 포함되어 있습니다."
              : "파일 이름 기준으로 알려진 민감 항목이 없습니다."}{" "}
            저장 전 내용을 확인하세요.
          </Note>
          <SaveFile file={output.file} error={error} clear={() => setOutput(undefined)} />
        </>
      )}
    </>
  )
}
