import { parseDocument } from 'yaml'
import type { Vault } from './types'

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
