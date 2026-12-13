import { isProjectFile } from './projectFiles'
import { readThreads } from './reviews'
import { localDay, readDay } from './dates'
import { isScalar, isSeq, parseDocument } from 'yaml'
import { ConflictError, statuses, type Card, type Status, type Vault } from './types'
import { isWorkspacePath } from './attachments'
import { categoryKey } from './categories'
import { projectStructureLock, writeContents } from './fileWrites'

function parseCard(source: string, filename: string, legacyNumber?: string, flatWork = false): Card | null {
  const match = source.match(/^\uFEFF?---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m)
  if (!match || match.index !== 0) return null
  const document = parseDocument(match[1])
  if (document.errors.length) return null
  flatWork ||= legacyNumber === undefined && document.has('workNumber')
  const number = flatWork ? document.get('workNumber') : legacyNumber
  if (flatWork && (typeof number !== 'string' || !/^\d{4,}$/.test(number))) return null
  const workNumber = typeof number === 'string' ? number : undefined
  const issue = document.get('issueUrl')
  const reviews = document.get('githubReviews', true)
  const notes = document.get('reviewNotes')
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
    githubReviews: isSeq(reviews) ? readThreads(reviews.toJSON()) : undefined,
    reviewNotes: typeof notes === 'string' ? notes : undefined,
    issueUrl: typeof issue === 'string' && /^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/issues\/[1-9]\d*$/.test(issue) ? issue : undefined,
    startDate: readDay(document.get('startDate')) ?? localDay(new Date(createdAt)),
    dueDate: readDay(document.get('dueDate')),
    workFilename: flatWork ? filename : undefined, body: source.slice(match[0].length) }
}

export async function readCards(vault: Vault) {
  const cards: Card[] = []
  let unreadable = 0
  for await (const entry of vault.cards.values()) {
    if (isProjectFile(entry.name) || entry.kind !== 'file' || !entry.name.endsWith('.md')) continue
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
    if (card.githubReviews) yaml.set('githubReviews', card.githubReviews)
    if (card.reviewNotes !== undefined) yaml.set('reviewNotes', card.reviewNotes)
    if (card.issueUrl) yaml.set('issueUrl', card.issueUrl)
    else yaml.delete('issueUrl')
    yaml.set('startDate', card.startDate)
    if (card.dueDate) yaml.set('dueDate', card.dueDate)
    else yaml.delete('dueDate')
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
