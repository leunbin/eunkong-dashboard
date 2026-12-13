import { projectIndex as index, isProjectFile } from '../../storage/projectFiles'
import { useEffect, useRef, useState } from 'react'
import { projectStructureLock, writeContents } from '../../storage/fileWrites'
import type { Category } from '../../storage/types'

export type Entry = { id: string; title: string; tasks: string[] }
export type Note = Entry & { folder: string; pinned: boolean; updated: string; body: string }
type Plan = { enabled: boolean; description: string; links?: string; milestones: Entry[] }
type Studio = Plan & { notes: Note[] }
const empty: Studio = { enabled: false, description: '', milestones: [], notes: [] }
const filename = (id: string) => id + '.project.md'
const serialize = (data: object) => '---\n' + JSON.stringify(data) + '\n---\n'

function files({notes, ...plan}: Studio) {
  const result = new Map([[index, serialize(plan)]])
  for (const {body, ...meta} of notes) result.set(filename(meta.id), serialize(meta) + body)
  return result
}

type Directory = FileSystemDirectoryHandle
async function read(dir: Directory, name: string) {
  try { return await (await (await dir.getFileHandle(name)).getFile()).text() }
  catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return
    throw error
  }
}

function record(source: string) {
  const match = /^---\r?\n([^\n]+)\n---\r?\n/.exec(source)
  if (!match) throw Error()
  return { meta: JSON.parse(match[1]), body: source.slice(match[0].length) }
}

function valid(entry: Entry) {
  return typeof entry.title === 'string' && typeof entry.id === 'string' &&
    Array.isArray(entry.tasks) && entry.tasks.every(id => typeof id === 'string')
}

async function load(dir: Directory) {
  const raw = new Map<string, string>()
  const source = await read(dir,index)
  if (source === undefined) return { data: empty, raw }
  const plan: Plan = record(source).meta
  if ((plan.links !== undefined && typeof plan.links !== 'string') || typeof plan.enabled !== 'boolean' || typeof plan.description !== 'string' || !plan.milestones.every(valid)) throw Error()
  raw.set(index, source)
  const notes: Note[] = []
  for await (const file of dir.values()) {
    if (file.name === index || !isProjectFile(file.name)) continue
    const content = await read(dir,file.name)
    if (!content) throw Error()
    const {meta,body} = record(content)
    if (!valid(meta) || filename(meta.id) !== file.name || typeof meta.folder !== 'string' ||
      typeof meta.updated !== 'string' || typeof meta.pinned !== 'boolean') throw Error()
    raw.set(file.name,content)
    notes.push({...meta,body})
  }
  return {data:{...plan,notes},raw}
}

export async function initializeStudio(dir: Directory) {
  const {notes, ...plan} = empty
  await writeContents(await dir.getFileHandle(index,{create:true}),serialize({...plan,enabled:true}))
}

export function useStudio(category: Category | undefined, changed: () => void) {
  const dir = category?.directory
  const [session,setSession] = useState<{dir:Directory; data:Studio; raw:Map<string,string>}>()
  const [state,setState] = useState('')
  const queue = useRef(Promise.resolve())
  const pending = useRef(0)
  const current = useRef(session)
  useEffect(() => {
    let active = true
    current.current = undefined
    setSession(undefined)
    setState('')
    if (dir) void queue.current.then(() => load(dir)).then(result => {
      if (active) {
        current.current = {dir,...result}
        setSession(current.current)
      }
    }).catch(() => { if (active) setState('문서 파일을 읽을 수 없습니다. 파일 형식을 확인해 주세요.') })
    return () => { active = false }
  },[dir])

  function update(patch: Partial<Studio>) {
    const previous = current.current
    if (!previous || previous.dir !== dir) return
    const data = {...previous.data,...patch}
    const {raw} = previous
    current.current = {...previous,data}
    setSession(current.current)
    pending.current++
    setState('저장 중…')
    queue.current = queue.current.then(async () => {
      try {
        // Skip superseded keystrokes while an earlier write is in flight.
        if (current.current?.raw === raw && current.current.data !== data) return
        await navigator.locks.request(projectStructureLock, async () => {
          const next = files(data)
          for (const name of new Set([...next.keys(),...raw.keys()])) {
            const source = next.get(name)
            if (source === raw.get(name)) continue
            if (await read(previous.dir,name) !== raw.get(name)) throw Error()
            if (source === undefined) {
              await previous.dir.removeEntry(name)
              raw.delete(name)
            } else {
              await writeContents(await previous.dir.getFileHandle(name,{create:true}),source)
              raw.set(name,source)
            }
          }
        })
        changed()
        if (current.current?.data === data) setState('저장됨')
      } catch {
        if (current.current?.raw === raw) setState('저장 실패 · 외부 변경 또는 쓰기 권한을 확인해 주세요.')
      } finally { pending.current-- }
    })
  }
  const failed = state.startsWith('저장 실패')
  useEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      if (pending.current || failed) event.preventDefault()
    }
    window.addEventListener('beforeunload',warn)
    return () => window.removeEventListener('beforeunload',warn)
  },[failed])
  function canLeave() {
    if (pending.current) return false
    return !failed || confirm('프로젝트 문서가 저장되지 않았습니다. 변경 사항을 버리고 이동할까요?')
  }
  const ready = !!session && session.dir === dir
  return {data: ready ? session.data : empty, ready, update, state, failed, canLeave}
}
export type StudioModel = ReturnType<typeof useStudio>
