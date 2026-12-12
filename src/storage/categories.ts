import { ConflictError, type Category, type Vault } from './types'
import { projectStructureLock, writeContents } from './fileWrites'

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
