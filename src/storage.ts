import { isScalar, isSeq, parseDocument } from 'yaml'

const projectStructureLock = 'projectdesk-project-structure'

export const statuses = ['backlog', 'todo', 'doing', 'blocked', 'done'] as const
export type Status = typeof statuses[number]
export const statusLabels: Record<Status, string> = { backlog: '백로그', todo: '할 일', doing: '진행 중', blocked: '막힘', done: '완료' }
export type Card = {
  id: string
  title: string
  status: Status
  createdAt: string
  updatedAt: string
  body: string
  source: string | null
  workNumber?: string
  workFilename?: string
  legacyWork?: boolean
  projectPath?: string[]
}
export type Vault = {
  root: FileSystemDirectoryHandle
  cards: FileSystemDirectoryHandle
  attachments: FileSystemDirectoryHandle
}

export class ConflictError extends Error {
  constructor() {
    super('디스크에서 카드 파일이 변경되었거나 이동되었습니다. 작성 중인 내용은 유지됩니다.')
  }
}

function parseCard(source: string, filename: string, legacyNumber?: string, flatWork = false): Card | null {
  const match = source.match(/^\uFEFF?---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m)
  if (!match || match.index !== 0) return null
  const document = parseDocument(match[1])
  if (document.errors.length) return null
  flatWork ||= legacyNumber === undefined && document.has('workNumber')
  const number = flatWork ? document.get('workNumber') : legacyNumber
  if (flatWork && (typeof number !== 'string' || !/^\d{4,}$/.test(number))) return null
  const workNumber = typeof number === 'string' ? number : undefined
  const id = document.get('id')
  const title = document.get('title')
  const status = document.get('status') as Status
  const createdAt = document.get('createdAt')
  const updatedAt = document.get('updatedAt')
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id) || (!flatWork && filename !== (legacyNumber ? 'index.md' : id + '.md')) ||
      typeof title !== 'string' || !statuses.includes(status) ||
      typeof createdAt !== 'string' || typeof updatedAt !== 'string') return null
  const path = document.get('projectPath', true)
  const parts = isSeq(path) ? path.items.map(item => isScalar(item) ? item.value : undefined) : []
  const projectPath = parts.every(part => typeof part === 'string') && isWorkspacePath(parts) ? parts : undefined
  return { id, title, status, createdAt, updatedAt, source, workNumber, projectPath,
    workFilename: flatWork ? filename : undefined, body: source.slice(match[0].length) }
}

export async function openVault(root: FileSystemDirectoryHandle): Promise<Vault> {
  const cards = await root.getDirectoryHandle('cards', { create: true })
  const attachments = await root.getDirectoryHandle('attachments', { create: true })
  return { root, cards, attachments }
}

export async function readCards(vault: Vault) {
  const cards: Card[] = []
  let unreadable = 0
  for await (const entry of vault.cards.values()) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.md')) continue
    try {
      const card = parseCard(await (await (entry as FileSystemFileHandle).getFile()).text(), entry.name)
      if (card) cards.push(card)
      else unreadable++
    } catch {
      unreadable++
    }
  }
  cards.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { cards, unreadable }
}

async function oldWorkDirectory(vault: Vault) {
  try {
    return await vault.root.getDirectoryHandle('업무')
  } catch (error) {
    if (error instanceof DOMException && ['NotFoundError', 'TypeMismatchError'].includes(error.name)) return undefined
    throw error
  }
}

export async function readWork(vault: Vault) {
  const cards: Card[] = []
  let unreadable = 0
  const folder = await oldWorkDirectory(vault)
  if (!folder) return { cards, unreadable }
  for await (const entry of folder.values()) {
    const legacy = entry.kind === 'directory' && /^\d{4,}$/.test(entry.name)
    const flat = entry.kind === 'file' && !entry.name.startsWith('.') && entry.name.endsWith('.md')
    if (!legacy && !flat) continue
    try {
      const source = legacy
        ? await readCurrent(entry as FileSystemDirectoryHandle, 'index.md')
        : await (await (entry as FileSystemFileHandle).getFile()).text()
      if (source === null) continue
      const card = parseCard(source, legacy ? 'index.md' : entry.name, legacy ? entry.name : undefined, flat)
      if (card) cards.push({ ...card, legacyWork: true })
      else unreadable++
    } catch {
      unreadable++
    }
  }
  return { cards, unreadable }
}

function safeFilePart(value: string, maxBytes: number, fallback: string) {
  const clean = value.normalize('NFC').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^[.]+|[. ]+$/g, '')
  const encoder = new TextEncoder()
  let result = ''
  let bytes = 0
  for (const character of clean) {
    bytes += encoder.encode(character).length
    if (bytes > maxBytes) break
    result += character
  }
  return result.trim() || fallback
}

function workFileName(card: Card) {
  const project = safeFilePart(card.projectPath?.at(-1) ?? '기본 프로젝트', 75, '프로젝트')
  const title = safeFilePart(card.title, 145, '제목 없음')
  return project + '-' + card.workNumber + '-' + title + '.md'
}

async function nextProjectNumber(vault: Vault, path: string[]) {
  const key = categoryKey(path)
  const [local, old] = await Promise.all([readCards(vault), readWork(vault)])
  let next = 1n
  for (const card of [...local.cards, ...old.cards.filter(card => categoryKey(card.projectPath ?? []) === key)]) {
    if (!card.workNumber) continue
    const number = BigInt(card.workNumber) + 1n
    if (number > next) next = number
  }
  return next
}

export async function saveNewWork(vault: Vault, card: Card) {
  const path = card.projectPath ?? []
  return navigator.locks.request(projectStructureLock, { mode: 'shared' }, () =>
    navigator.locks.request('projectdesk-work-numbers/' + categoryKey(path), async () => {
    const sequenceName = '.next-work-number'
    const sequence = (await readCurrent(vault.cards, sequenceName))?.trim()
    const existing = await nextProjectNumber(vault, path)
    const persisted = sequence && /^\d+$/.test(sequence) ? BigInt(sequence) : 1n
    const number = existing > persisted ? existing : persisted
    const workNumber = number.toString().padStart(4, '0')
    const next = { ...card, workNumber }
    const counter = await vault.cards.getFileHandle(sequenceName, { create: true })
    await writeContents(counter, String(number + 1n))
    return writeCardContents(vault, { ...next, workFilename: workFileName(next) })
  }))
}

async function readCurrent(directory: FileSystemDirectoryHandle, name: string) {
  try {
    return await (await (await directory.getFileHandle(name)).getFile()).text()
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return null
    throw error
  }
}

async function writeContents(handle: FileSystemFileHandle, source: string | Blob, beforeClose?: () => Promise<void>) {
  const stream = await handle.createWritable()
  try {
    await stream.write(source)
    await beforeClose?.()
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}

async function cardFile(vault: Vault, card: Card) {
  if (!card.legacyWork) return { directory: vault.cards, filename: card.workFilename ?? card.id + '.md' }
  const folder = await oldWorkDirectory(vault)
  if (!folder) throw new ConflictError()
  if (card.workFilename) return { directory: folder, filename: card.workFilename }
  try {
    return { directory: await folder.getDirectoryHandle(card.workNumber!), filename: 'index.md' }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') throw new ConflictError()
    throw error
  }
}

export function writeCard(vault: Vault, card: Card): Promise<Card> {
  return navigator.locks.request(projectStructureLock, { mode: 'shared' }, () => writeCardContents(vault, card))
}

async function writeCardContents(vault: Vault, card: Card): Promise<Card> {
  return navigator.locks.request('projectdesk-card-' + card.id, async () => {
    const updatedAt = new Date().toISOString()
    const header = card.source?.match(/^\uFEFF?---\r?\n([\s\S]*?)^---[^\S\r\n]*(?:\r?\n|$)/m)?.[1] ?? ''
    const yaml = parseDocument(header)
    yaml.set('id', card.id)
    yaml.set('title', card.title)
    yaml.set('status', card.status)
    yaml.set('createdAt', card.createdAt)
    yaml.set('updatedAt', updatedAt)
    if (card.workFilename) yaml.set('workNumber', card.workNumber)
    if (card.workNumber && card.projectPath?.length) yaml.set('projectPath', card.projectPath)
    const source = '---\n' + yaml.toString({ lineWidth: 0 }) + '---\n' + card.body
    const { directory, filename } = await cardFile(vault, card)
    const verifyOriginal = async () => {
      if (await readCurrent(directory, filename) !== card.source) throw new ConflictError()
    }
    await verifyOriginal()
    let destination = card.workFilename ? workFileName(card) : filename
    if (destination !== filename && await readCurrent(directory, destination) !== null) {
      const original = await directory.getFileHandle(filename)
      const target = await directory.getFileHandle(destination)
      if (!await original.isSameEntry(target)) throw new ConflictError()
      destination = filename
    }
    const renamed = destination !== filename
    const handle = await directory.getFileHandle(destination, { create: renamed || card.source === null })
    try {
      await writeContents(handle, source, card.source === null ? undefined : verifyOriginal)
      if (renamed) {
        await verifyOriginal()
        await directory.removeEntry(filename)
      }
    } catch (error) {
      if (renamed || card.source === null) {
        const written = await readCurrent(directory, destination).catch(() => null)
        if (written === source || written === '') await directory.removeEntry(destination).catch(() => {})
      }
      throw error
    }
    return { ...card, updatedAt, source, workFilename: card.workFilename ? destination : undefined }
  })
}

export async function deleteCard(vault: Vault, card: Card) {
  if (card.source === null) throw new ConflictError()
  return navigator.locks.request(projectStructureLock, { mode: 'shared' }, () =>
    navigator.locks.request('projectdesk-card-' + card.id, async () => {
    try {
      const { directory, filename } = await cardFile(vault, card)
      if (await readCurrent(directory, filename) !== card.source) throw new ConflictError()
      await directory.removeEntry(filename)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') throw new ConflictError()
      throw error
    }
  }))
}

export async function listAttachments(vault: Vault) {
  const names: string[] = []
  for await (const handle of vault.attachments.values()) {
    if (handle.kind === 'file') names.push(handle.name)
  }
  return names.sort((a, b) => a.localeCompare(b, 'ko'))
}

export async function copyAttachment(vault: Vault, file: File) {
  return navigator.locks.request('projectdesk-attachments', async () => {
    const existing = new Set<string>()
    for await (const handle of vault.attachments.values()) existing.add(handle.name.normalize('NFC').toLowerCase())
    const original = file.name.replace(/[\\/\u0000-\u001f]/g, '_')
    const dot = original.lastIndexOf('.')
    const stem = dot > 0 ? original.slice(0, dot) : original
    const ext = dot > 0 ? original.slice(dot) : ''
    let name = original
    for (let suffix = 2; existing.has(name.normalize('NFC').toLowerCase()); suffix++) {
      name = stem + ' (' + suffix + ')' + ext
    }
    const handle = await vault.attachments.getFileHandle(name, { create: true })
    try {
      const stream = await handle.createWritable()
      try {
        await stream.write(file)
        await stream.close()
      } catch (error) {
        await stream.abort().catch(() => {})
        throw error
      }
    } catch (error) {
      await vault.attachments.removeEntry(name).catch(() => {})
      throw error
    }
    return handle.name
  })
}

export async function readAttachment(vault: Vault, name: string) {
  return (await vault.attachments.getFileHandle(name)).getFile()
}

export function downloadAttachment(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function rememberFolder(mode: 'get'): Promise<FileSystemDirectoryHandle | undefined>
export function rememberFolder(mode: 'set' | 'clear', folder?: FileSystemDirectoryHandle): Promise<undefined>
export async function rememberFolder(mode: 'get' | 'set' | 'clear', folder?: FileSystemDirectoryHandle) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('projectdesk', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('settings')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise<FileSystemDirectoryHandle | undefined>((resolve, reject) => {
      const transaction = db.transaction('settings', mode === 'get' ? 'readonly' : 'readwrite')
      const store = transaction.objectStore('settings')
      const request = mode === 'get' ? store.get('folder') :
        mode === 'clear' ? store.delete('folder') : store.put(folder, 'folder')
      transaction.oncomplete = () => resolve(mode === 'get' ? request.result : undefined)
      transaction.onabort = () => reject(transaction.error)
      transaction.onerror = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

export type Category = {
  path: string[]
  directory: FileSystemDirectoryHandle
  children: Category[]
}

export function categoryKey(path: string[]) {
  return path.join('/')
}

export async function readCategories(directory: FileSystemDirectoryHandle, path: string[] = []): Promise<Category[]> {
  const categories: Category[] = []
  for await (const handle of directory.values()) {
    if (handle.kind !== 'directory' || handle.name.startsWith('.')) continue
    const directory = handle as FileSystemDirectoryHandle
    const childPath = [...path, directory.name]
    categories.push({ path: childPath, directory, children: await readCategories(directory, childPath) })
  }
  return categories.sort((a, b) => a.directory.name.localeCompare(b.directory.name, 'ko'))
}

function projectName(input: string) {
  const name = input.trim().normalize('NFC')
  if (!name || name.startsWith('.') || /[\\/:*?"<>|\x00-\x1f]/.test(name) ||
      new TextEncoder().encode(name).length > 255) {
    throw new Error('폴더 이름을 확인해 주세요. 점으로 시작하는 이름이나 경로 문자는 사용할 수 없습니다.')
  }
  return name
}

export async function createCategory(parent: FileSystemDirectoryHandle, input: string) {
  const name = projectName(input)
  return navigator.locks.request(projectStructureLock, async () => {
    for await (const entry of parent.values()) {
      if (entry.name.normalize('NFC').toLowerCase() === name.toLowerCase()) {
        throw new Error('이 위치에 같은 이름의 파일이나 폴더가 있습니다.')
      }
    }
    return parent.getDirectoryHandle(name, { create: true })
  })
}

async function categoryParent(vault: Vault, category: Category) {
  let parent = await vault.root.getDirectoryHandle('cards')
  for (const name of category.path.slice(0, -1)) parent = await parent.getDirectoryHandle(name)
  const entry = await parent.getDirectoryHandle(category.directory.name)
  if (!await entry.isSameEntry(category.directory)) throw new ConflictError()
  return parent
}

type FolderSnapshot = Map<string, File | FolderSnapshot>

async function snapshotFolder(folder: FileSystemDirectoryHandle): Promise<FolderSnapshot> {
  const snapshot: FolderSnapshot = new Map()
  for await (const entry of folder.values()) {
    snapshot.set(entry.name, entry.kind === 'directory'
      ? await snapshotFolder(entry as FileSystemDirectoryHandle)
      : await (entry as FileSystemFileHandle).getFile())
  }
  return snapshot
}

function sameFolder(before: FolderSnapshot, after: FolderSnapshot): boolean {
  if (before.size !== after.size) return false
  for (const [name, item] of before) {
    const current = after.get(name)
    if (item instanceof Map) {
      if (!(current instanceof Map) || !sameFolder(item, current)) return false
    } else if (!(current instanceof File) || item.size !== current.size || item.lastModified !== current.lastModified) {
      return false
    }
  }
  return true
}

async function copyFolder(snapshot: FolderSnapshot, target: FileSystemDirectoryHandle) {
  for (const [name, item] of snapshot) {
    if (item instanceof Map) await copyFolder(item, await target.getDirectoryHandle(name, { create: true }))
    else await writeContents(await target.getFileHandle(name, { create: true }), item)
  }
}

export async function renameCategory(vault: Vault, category: Category, input: string) {
  const name = projectName(input)
  const original = category.directory.name
  if (name === original) return category.path

  return navigator.locks.request(projectStructureLock, async () => {
    const parent = await categoryParent(vault, category)
    for await (const entry of parent.values()) {
      if (entry.name !== original && entry.name.normalize('NFC').toLowerCase() === name.toLowerCase()) {
        throw new Error('이 위치에 같은 이름의 파일이나 폴더가 있습니다.')
      }
    }
    // A temporary copy also handles case-only renames on case-insensitive filesystems.
    const copyName = original.toLowerCase() === name.toLowerCase() ? '.projectdesk-rename-' + crypto.randomUUID() : name
    const source = await snapshotFolder(category.directory)
    const copy = await parent.getDirectoryHandle(copyName, { create: true })
    try {
      await copyFolder(source, copy)
      if (!sameFolder(source, await snapshotFolder(category.directory))) throw new ConflictError()
      await categoryParent(vault, category)
      await parent.removeEntry(original, { recursive: true })
    } catch (error) {
      await parent.removeEntry(copyName, { recursive: true }).catch(() => {})
      throw error
    }

    if (copyName !== name) {
      const saved = await snapshotFolder(copy)
      const target = await parent.getDirectoryHandle(name, { create: true })
      try {
        await copyFolder(saved, target)
      } catch (error) {
        await parent.removeEntry(name, { recursive: true }).catch(() => {})
        try {
          await copyFolder(saved, await parent.getDirectoryHandle(original, { create: true }))
        } catch {
          throw new Error('폴더 이름을 변경할 수 없습니다. 복사본은 ' + copyName + '에 보관되어 있습니다.')
        }
        await parent.removeEntry(copyName, { recursive: true }).catch(() => {})
        throw error
      }
      await parent.removeEntry(copyName, { recursive: true }).catch(() => {})
    }
    return [...category.path.slice(0, -1), name]
  })
}

export async function deleteCategory(vault: Vault, category: Category) {
  return navigator.locks.request(projectStructureLock, async () => {
    const parent = await categoryParent(vault, category)
    await parent.removeEntry(category.directory.name, { recursive: true })
  })
}

export type WorkspaceFile = { title: string; path: string[] }

export function fileTitle(name: string) {
  const end = name.lastIndexOf('.')
  return end > 0 ? name.slice(0, end) : name
}

async function workspaceFileTitle(handle: FileSystemFileHandle) {
  if (handle.name.toLowerCase().endsWith('.md')) {
    try {
      const file = await handle.getFile()
      const beginning = await file.slice(0, 64 * 1024).text()
      const header = beginning.match(/^\uFEFF?---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m)
      if (header?.index === 0) {
        const document = parseDocument(header[1])
        const title = document.errors.length ? undefined : document.get('title')
        if (typeof title === 'string' && title.trim()) return title.trim()
      }
    } catch {
      // The name is still usable when frontmatter cannot be read.
    }
  }
  return fileTitle(handle.name)
}

export function isWorkspacePath(path: string[]) {
  return path.length > 0 && path.every(name => name && name !== '.' && name !== '..' && !/[\\/\x00]/.test(name))
}

export async function listWorkspaceFiles(root: FileSystemDirectoryHandle): Promise<WorkspaceFile[]> {
  const files: WorkspaceFile[] = []
  async function visit(directory: FileSystemDirectoryHandle, parent: string[]) {
    for await (const entry of directory.values()) {
      const path = [...parent, entry.name]
      if (entry.name.startsWith('.') || !isWorkspacePath(path)) continue
      if (entry.kind === 'directory') await visit(entry as FileSystemDirectoryHandle, path)
      else files.push({ title: await workspaceFileTitle(entry as FileSystemFileHandle), path })
    }
  }
  await visit(root, [])
  return files.sort((a, b) => a.title.localeCompare(b.title, 'ko', { numeric: true }) ||
    a.path.join('/').localeCompare(b.path.join('/'), 'ko', { numeric: true }))
}

export async function readWorkspaceFile(root: FileSystemDirectoryHandle, path: string[]) {
  if (!isWorkspacePath(path)) throw new Error('유효하지 않은 파일 경로입니다.')
  let directory = root
  for (const name of path.slice(0, -1)) directory = await directory.getDirectoryHandle(name)
  return (await directory.getFileHandle(path.at(-1)!)).getFile()
}
