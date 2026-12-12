import type { Vault } from './types'

export async function openVault(root: FileSystemDirectoryHandle): Promise<Vault> {
  const cards = await root.getDirectoryHandle('cards', { create: true })
  const attachments = await root.getDirectoryHandle('attachments', { create: true })
  return { root, cards, attachments }
}

export function rememberFolder(mode: 'get'): Promise<FileSystemDirectoryHandle | undefined>
export function rememberFolder(mode: 'set' | 'clear', folder?: FileSystemDirectoryHandle): Promise<undefined>
export async function rememberFolder(mode: 'get' | 'set' | 'clear', folder?: FileSystemDirectoryHandle) {
  return setting<FileSystemDirectoryHandle>('folder', mode, folder)
}

export async function setting<T>(key: string, mode: 'get' | 'set' | 'clear', value?: T) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('projectdesk', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('settings')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const transaction = db.transaction('settings', mode === 'get' ? 'readonly' : 'readwrite')
      const store = transaction.objectStore('settings')
      const request = mode === 'get' ? store.get(key) :
        mode === 'clear' ? store.delete(key) : store.put(value, key)
      transaction.oncomplete = () => resolve(mode === 'get' ? request.result : undefined)
      transaction.onabort = () => reject(transaction.error)
      transaction.onerror = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}
