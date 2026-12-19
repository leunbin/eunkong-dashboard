import { useEffect, useRef } from 'react'
import { type Vault } from '../../storage/types'
import { downloadAttachment, readAttachment } from '../../storage/attachments'

export type Preview = { file: File; text?: string; image?: string }

const imageTypes: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon',
}

export function imageType(file: Pick<File, 'type' | 'name'>) {
  // Some file providers report SVG as XML or plain text.
  if (/\.svg$/i.test(file.name)) return imageTypes.svg
  if (Object.values(imageTypes).includes(file.type) || file.type === 'image/vnd.microsoft.icon') return file.type
  if (!file.type || file.type === 'application/octet-stream') {
    const extension = file.name.split('.').at(-1)?.toLowerCase() ?? ''
    if (Object.hasOwn(imageTypes, extension)) return imageTypes[extension]
  }
}

export function imageObjectUrl(file: File) {
  const type = imageType(file)
  if (!type) return
  return URL.createObjectURL(type === file.type ? file : file.slice(0, file.size, type))
}

export async function previewAttachment(vault: Vault, name: string): Promise<Preview | undefined> {
  return previewFile(await readAttachment(vault, name))
}

export async function previewFile(file: File): Promise<Preview | undefined> {
  const image = imageObjectUrl(file)
  if (image) return { file, image }
  if (file.size <= 1_000_000 && (/^text\//.test(file.type) || /\.(txt|md|csv|log)$/i.test(file.name))) {
    return { file, text: await file.text() }
  }
  downloadAttachment(file)
}

export function AttachmentPreview({ preview, onClose }: { preview: Preview; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
    return () => {
      if (preview.image) URL.revokeObjectURL(preview.image)
    }
  }, [preview])

  return <dialog className="preview" ref={dialog} aria-label="첨부 미리보기" onClose={onClose}>
    <div className="picker-heading"><strong>{preview.file.name}</strong>
      <button className="button small" onClick={() => dialog.current?.close()}>닫기</button></div>
    {preview.image ? <img className={imageType(preview.file) === 'image/svg+xml' ? 'svg-preview' : undefined} src={preview.image} alt={preview.file.name} /> : <pre>{preview.text}</pre>}
    <button className="button small" onClick={() => downloadAttachment(preview.file)}>다운로드</button>
  </dialog>
}
