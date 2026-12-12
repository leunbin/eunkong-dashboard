import { github, type Change } from './github'
import { projectStructureLock, writeContents } from './fileWrites'
import { setting } from './vault'

export class SyncReviewRequired extends Error {}

type Root = FileSystemDirectoryHandle
type History = { root: Root; files: Map<string, string>; time: number; auto: boolean }
type Local = { sha: string; file?: File }
const limit = 2250000
const roots = ['cards', 'attachments', '업무']
const marker = '/.gitkeep'
const missing = (e: unknown) => e instanceof DOMException && e.name === 'NotFoundError'
const changed = () => new Error('파일이 변경됐습니다. 다시 비교해 주세요.')

export async function historyFor(root: Root) {
  const saved = await setting<History>('github-main', 'get')
  if (saved && await root.isSameEntry(saved.root)) return saved
}

export async function setAutomatic(root: Root, auto: boolean) {
  const saved = await historyFor(root)
  if (!saved) throw changed()
  await setting('github-main', 'set', { ...saved, auto })
}

function managed(path: string) {
  const [root, ...parts] = path.split('/')
  if (!roots.includes(root) || !parts.length || parts.some(p => !p || /[\\\x00-\x1f]/.test(p))) return false
  const name = parts.pop()!
  if (parts.some(p => p.startsWith('.'))) return false
  if (root === 'attachments') return !name.startsWith('.')
  return (!name.startsWith('.') && name.endsWith('.md')) ||
    (root === 'cards' && (name === '.next-work-number' || (name === '.gitkeep' && parts.length > 0)))
}

async function digest(bytes: Uint8Array) {
  const prefix = new TextEncoder().encode('blob ' + bytes.length + '\0')
  const data = new Uint8Array(prefix.length + bytes.length)
  data.set(prefix)
  data.set(bytes, prefix.length)
  const hash = await crypto.subtle.digest('SHA-1', data)
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
}

async function parent(root: Root, path: string, create = false) {
  const parts = path.split('/')
  const name = parts.pop()!
  for (const part of parts) root = await root.getDirectoryHandle(part, { create })
  return { dir: root, name }
}

async function scan(root: Root) {
  const files = new Map<string, Local>()
  const empty = await digest(new Uint8Array())
  async function visit(dir: Root, prefix: string) {
    if (prefix.startsWith('cards/')) files.set(prefix + marker, { sha: empty })
    for await (const entry of dir.values()) {
      const path = prefix + '/' + entry.name
      if (entry.kind === 'directory') {
        if (!entry.name.startsWith('.')) await visit(entry as Root, path)
      } else if (managed(path) && !path.endsWith(marker)) {
        const file = await (entry as FileSystemFileHandle).getFile()
        if (file.size > limit) throw new Error('2.25 MB 한도를 초과했습니다. ' + path)
        files.set(path, { file, sha: await digest(new Uint8Array(await file.arrayBuffer())) })
      }
    }
  }
  for (const name of roots) {
    let dir
    try { dir = await root.getDirectoryHandle(name) } catch (e) { if (missing(e)) continue; throw e }
    await visit(dir, name)
  }
  return files
}

export type Plan = {
  head: string | null; uploads: Change[]; downloads: Change[]; conflicts: string[]
  first: boolean; signature: string
}

async function compare(root: Root) {
  const [remote, local, saved] = await Promise.all([github.index(), scan(root), historyFor(root)])
  const files = new Map<string, string>()
  for (const file of remote.files) {
    if (!managed(file.path)) continue
    if (file.size > limit) throw new Error('2.25 MB 한도를 초과했습니다. ' + file.path)
    if (file.path.endsWith(marker) && file.size) throw new Error('비어 있지 않은 폴더 표시 파일이 있습니다. ' + file.path)
    files.set(file.path, file.sha)
  }
  const uploads: Change[] = [], downloads: Change[] = [], conflicts: string[] = []
  const paths = [...new Set([...local.keys(), ...files.keys(), ...saved?.files.keys() ?? []])].sort()
  for (const path of paths) {
    const base = saved?.files.get(path), here = local.get(path)?.sha, there = files.get(path)
    if (here === there) continue
    if (base === there) uploads.push({ path, sha: here ?? null })
    else if (base === here) downloads.push({ path, sha: there ?? null })
    else conflicts.push(path)
  }
  const signature = JSON.stringify([remote.head, uploads, downloads, conflicts, paths.map(p => local.get(p)?.sha)])
  const plan: Plan = { head: remote.head, uploads, downloads, conflicts, first: !saved, signature }
  return { plan, local, files, saved }
}

export async function preview(root: Root) {
  return (await compare(root)).plan
}

export async function synchronize(root: Root, approved?: Plan) {
  return navigator.locks.request(projectStructureLock, () => navigator.locks.request('projectdesk-attachments', async () => {
    const { plan, local, files, saved } = await compare(root)
    if (approved && approved.signature !== plan.signature) throw changed()
    if (plan.conflicts.length) throw new SyncReviewRequired('양쪽에서 수정한 파일이 있습니다. 설정에서 충돌을 확인하세요.')
    if (!approved && (!saved?.auto || plan.downloads.length)) throw new SyncReviewRequired('GitHub 변경 사항을 설정에서 먼저 확인하세요.')
    const staged = new Map<string, Uint8Array<ArrayBuffer>>()
    for (const { path, sha } of plan.downloads) {
      if (!sha || path.endsWith(marker)) continue
      const bytes = await github.download(path, plan.head!)
      if (await digest(bytes) !== sha) throw changed()
      staged.set(path, bytes)
    }
    let head = plan.head
    if (!head && plan.uploads.length) head = (await github.initialize()).head
    const sent = new Set(files.values())
    for (const { path, sha } of plan.uploads) {
      if (!sha || sent.has(sha)) continue
      const file = local.get(path)?.file
      const bytes = file ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array()
      if ((await github.upload(path, bytes)).sha !== sha) throw changed()
      sent.add(sha)
    }
    if (plan.uploads.length && head) await github.commit(head, plan.uploads)
    for (const { path, sha } of plan.uploads) {
      if (sha) files.set(path, sha)
      else files.delete(path)
    }
    // Apply writes before deletions. Never recursively remove untracked local files.
    for (const { path, sha } of [...plan.downloads].sort((a,b) => Number(!a.sha) - Number(!b.sha) || b.path.length - a.path.length)) {
      if (path.endsWith(marker)) {
        if (sha) await parent(root, path, true)
        else {
          const { dir, name } = await parent(root, path.slice(0, -marker.length))
          try { await dir.removeEntry(name) } catch (e) {
            if (!(e instanceof DOMException && e.name === 'InvalidModificationError')) throw e
          }
        }
        continue
      }
      const { dir, name } = await parent(root, path, !!sha)
      const verify = async () => {
        let current
        try {
          const file = await (await dir.getFileHandle(name)).getFile()
          current = await digest(new Uint8Array(await file.arrayBuffer()))
        } catch (e) { if (!missing(e)) throw e }
        if (current !== local.get(path)?.sha) throw changed()
      }
      await verify()
      if (sha) await writeContents(await dir.getFileHandle(name, { create: true }), new Blob([staged.get(path)!]),
        local.has(path) ? verify : undefined)
      else await dir.removeEntry(name)
    }
    const state: History = { root, time: Date.now(), files, auto: saved?.auto ?? false }
    await setting('github-main', 'set', state)
    return state
  }))
}

export async function backup(root: Root) {
  const target = await window.showDirectoryPicker({ mode: 'readwrite' })
  if (await root.resolve(target)) throw new Error('현재 저장 폴더 바깥의 위치를 선택하세요.')
  const name = 'ProjectDesk-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomUUID().slice(0, 6)
  return navigator.locks.request(projectStructureLock, async () => {
    const dest = await target.getDirectoryHandle(name, { create: true })
    async function copy(source: Root, output: Root) {
      for await (const entry of source.values()) {
        if (entry.kind === 'directory') {
          await copy(entry as Root, await output.getDirectoryHandle(entry.name, { create: true }))
        } else {
          const file = await (entry as FileSystemFileHandle).getFile()
          await writeContents(await output.getFileHandle(entry.name, { create: true }), file)
        }
      }
    }
    for (const folder of roots) {
      let dir
      try { dir = await root.getDirectoryHandle(folder) } catch (e) { if (missing(e)) continue; throw e }
      await copy(dir, await dest.getDirectoryHandle(folder, { create: true }))
    }
    return name
  })
}
