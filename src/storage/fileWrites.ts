export const projectStructureLock = 'projectdesk-project-structure'

export async function writeContents(handle: FileSystemFileHandle, source: string | Blob, beforeClose?: () => Promise<void>) {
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
