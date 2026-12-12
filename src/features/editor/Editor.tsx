import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { AlertCircle, Braces, CheckSquare, File, Heading, Link, List, Quote, Trash2, Type } from 'lucide-react'
import { makeBlock, type Block, type DocumentBlocks, type Kind } from './markdown'
import { AttachmentPreview, previewAttachment, type Preview } from './AttachmentPreview'
import { type Vault } from '../../storage/types'
import { copyAttachment, listAttachments } from '../../storage/attachments'

const commands = [
  { kind: 'paragraph', label: '문단', terms: 'text paragraph', icon: Type },
  { kind: 'heading', label: '제목', terms: 'heading title', icon: Heading },
  { kind: 'bullet', label: '글머리 목록', terms: 'list bullet', icon: List },
  { kind: 'checklist', label: '체크리스트', terms: 'task checklist todo', icon: CheckSquare },
  { kind: 'callout', label: '콜아웃', terms: 'callout note', icon: AlertCircle },
  { kind: 'quote', label: '인용', terms: 'quote', icon: Quote },
  { kind: 'code', label: '코드', terms: 'code', icon: Braces },
  { kind: 'upload', label: '첨부', terms: 'attachment upload', icon: File },
  { kind: 'browse', label: '파일 경로', terms: 'path file link', icon: Link },
] as const
type Action = typeof commands[number]['kind']
type Menu = { id: string; value: string; index: number }
const languages = ['plaintext', 'javascript', 'typescript', 'python', 'html', 'css', 'json', 'bash', 'sql', 'yaml', 'markdown', 'java', 'swift', 'go', 'rust', 'cpp']

type Props = {
  vault: Vault
  document: DocumentBlocks
  onChange: (document: DocumentBlocks) => void
  onBusy: (busy: boolean) => void
}

export function Editor({ vault, document: doc, onChange, onBusy }: Props) {
  const [menu, setMenu] = useState<Menu>()
  const [picker, setPicker] = useState<{ id: string; names: string[] }>()
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [focus, setFocus] = useState<{ id: string; offset?: number }>()
  const [preview, setPreview] = useState<Preview>()
  const fields = useRef(new Map<string, HTMLInputElement | HTMLTextAreaElement>())
  const uploadTarget = useRef('')
  const fileInput = useRef<HTMLInputElement>(null)
  const selectedCommand = useRef<HTMLButtonElement>(null)
  const filtered = menu ? commands.filter(command => {
    const words = (command.label + ' ' + command.terms).toLowerCase().replaceAll(' ', '')
    return words.includes(menu.value.slice(1).toLowerCase().replaceAll(' ', ''))
  }) : []

  useLayoutEffect(() => {
    if (focus) {
      const field = fields.current.get(focus.id)
      field?.focus()
      if (field) {
        const offset = focus.offset ?? field.value.length
        field.setSelectionRange(offset, offset)
      }
      setFocus(undefined)
    }
  }, [focus, doc])

  const menuId = menu?.id
  useLayoutEffect(() => {
    if (!menuId) return
    const field = fields.current.get(menuId)
    if (field) field.setSelectionRange(1, 1)
  }, [menuId])

  useLayoutEffect(() => {
    selectedCommand.current?.scrollIntoView({ block: 'nearest' })
  }, [menu?.index])

  function update(id: string, patch: Partial<Block>) {
    onChange({ ...doc, blocks: doc.blocks.map(block => block.id === id ? { ...block, original: undefined, ...patch } : block) })
  }

  function replace(id: string, kind: Kind, text = '', detail = '') {
    const blocks = doc.blocks.map(block => block.id === id ? { ...makeBlock(kind, text, detail, block.gap), id } : block)
    if (blocks.at(-1)?.kind !== 'paragraph') blocks.push(makeBlock())
    onChange({ ...doc, blocks })
    const next = blocks[blocks.findIndex(block => block.id === id) + 1]
    setFocus(kind === 'attachment' && next?.kind === 'paragraph' && !next.text ? { id: next.id } : { id })
  }

  function nextParagraph(block: Block, split?: { start: number; end: number }) {
    const index = doc.blocks.findIndex(item => item.id === block.id)
    const blocks = [...doc.blocks]
    const suffix = split ? block.text.slice(split.end) : ''
    if (split && split.start !== block.text.length) {
      blocks[index] = { ...block, original: undefined, text: block.text.slice(0, split.start) }
    }
    const next = blocks[index + 1]
    if (block.kind !== 'paragraph' && next?.kind === 'paragraph' && !next.text) {
      setFocus({ id: next.id, offset: 0 })
      return
    }
    const paragraph = makeBlock('paragraph', suffix)
    blocks.splice(index + 1, 0, paragraph)
    onChange({ ...doc, blocks })
    setFocus({ id: paragraph.id, offset: 0 })
  }

  async function select(action: Action, id: string) {
    setMenu(undefined)
    setError('')
    if (action === 'upload') {
      uploadTarget.current = id
      fileInput.current?.click()
    } else if (action === 'browse') {
      setBusy(true)
      onBusy(true)
      try {
        setSearch('')
        setPicker({ id, names: await listAttachments(vault) })
      } catch {
        setError('첨부 폴더를 읽을 수 없습니다.')
        setFocus({ id })
      } finally {
        setBusy(false)
        onBusy(false)
      }
    } else {
      replace(id, action, action === 'checklist' ? '[ ] ' : '', action === 'heading' ? '2' : '')
    }
  }

  async function upload(file?: File) {
    const id = uploadTarget.current
    if (!file) return
    setBusy(true)
    onBusy(true)
    try {
      replace(id, 'attachment', file.name, await copyAttachment(vault, file))
    } catch {
      setError('파일을 복사할 수 없습니다. 첨부 링크를 추가하지 않았습니다.')
      setFocus({ id })
    } finally {
      setBusy(false)
      onBusy(false)
    }
  }

  async function showAttachment(name: string) {
    setError('')
    setBusy(true)
    onBusy(true)
    try {
      setPreview(await previewAttachment(vault, name))
    } catch {
      setError('첨부 파일을 열 수 없습니다. 파일이 이동되었는지 확인해 주세요.')
    } finally {
      setBusy(false)
      onBusy(false)
    }
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>, block: Block) {
    if (event.nativeEvent.isComposing) return
    if (menu?.id === block.id) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMenu(undefined)
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const direction = event.key === 'ArrowDown' ? 1 : -1
        if (filtered.length) setMenu({ ...menu, index: (menu.index + direction + filtered.length) % filtered.length })
      } else if (event.key === 'Enter' && filtered[menu.index]) {
        event.preventDefault()
        void select(filtered[menu.index].kind, block.id)
      } else if (event.key === 'Enter') {
        event.preventDefault()
        update(block.id, { text: menu.value })
        setMenu(undefined)
      }
      return
    }
    if (event.key === '/' && block.kind === 'paragraph' && !block.text &&
        !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault()
      setMenu({ id: block.id, value: '/', index: 0 })
    } else if (event.key === 'Enter' && !event.shiftKey) {
      if (event.metaKey || event.ctrlKey || block.kind === 'heading') {
        event.preventDefault()
        nextParagraph(block)
      } else if (block.kind === 'paragraph') {
        event.preventDefault()
        nextParagraph(block, { start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd })
      }
    } else {
      const { selectionStart, selectionEnd } = event.currentTarget
      if (event.shiftKey || selectionStart !== selectionEnd) return
      const index = doc.blocks.findIndex(item => item.id === block.id)
      const previous = doc.blocks[index - 1]
      const next = doc.blocks[index + 1]
      if (event.key === 'ArrowDown' && selectionEnd === block.text.length && next) {
        event.preventDefault()
        setFocus({ id: next.id, offset: 0 })
      } else if (event.key === 'ArrowUp' && selectionStart === 0 && previous) {
        event.preventDefault()
        setFocus({ id: previous.id })
      } else if (event.key === 'Backspace' && selectionStart === 0 && block.kind === 'paragraph' &&
          previous && (previous.kind === 'paragraph' || !block.text)) {
        event.preventDefault()
        const blocks = [...doc.blocks]
        if (block.text) blocks[index - 1] = { ...previous, text: previous.text + block.text, original: undefined }
        blocks.splice(index, 1)
        onChange({ ...doc, blocks })
        setFocus({ id: previous.id, offset: previous.text.length })
      }
    }
  }

  const capture = (id: string) => (node: HTMLInputElement | HTMLTextAreaElement | null) => {
    if (node) fields.current.set(id, node)
    else fields.current.delete(id)
  }

  return <div className="editor">
    <fieldset disabled={busy}>
      <legend>본문</legend>
      {doc.blocks.map(block => <div className={'block block-' + block.kind} key={block.id}>
        <button type="button" className="icon-button remove-block" aria-label="블록 삭제" title="블록 삭제" onClick={() => {
          setMenu(undefined)
          const blocks = doc.blocks.filter(item => item.id !== block.id)
          onChange({ ...doc, blocks: blocks.length ? blocks : [makeBlock('paragraph', '', '', '')] })
        }}><Trash2 size={15} /></button>
        {block.kind === 'callout' && <div className="callout-title"><AlertCircle size={19} />
          <input aria-label="콜아웃 제목" placeholder="참고" value={block.detail} onChange={event => update(block.id, { detail: event.target.value })} />
        </div>}
        {block.kind === 'code' && <select aria-label="코드 언어" value={block.detail} onChange={event => update(block.id, { detail: event.target.value })}>
          <option value="">언어 선택</option>
          {[...new Set([...languages, ...(block.detail ? [block.detail] : [])])].map(language => <option key={language}>{language}</option>)}
        </select>}
        {block.kind === 'raw' && <span className="raw-label">Markdown 원문</span>}
        {block.kind === 'attachment' ? <div className="attachment">
          <File size={18} />
          <input ref={capture(block.id)} aria-label="첨부 표시 이름" value={block.text} onChange={event => update(block.id, { text: event.target.value })} onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              nextParagraph(block)
            }
          }} />
          <button type="button" className="button small" onClick={() => void showAttachment(block.detail)}>첨부 열기</button>
        </div> : <>
          {block.kind === 'checklist' && <div className="checklist-preview">{block.text.split('\n').map((line, index) =>
            <label key={index}><input type="checkbox" checked={/^\[[xX]\]/.test(line)} onChange={event => {
              const lines = block.text.split('\n')
              lines[index] = (event.target.checked ? '[x] ' : '[ ] ') + line.replace(/^\[[ xX]\] /, '')
              update(block.id, { text: lines.join('\n') })
            }} />{line.replace(/^\[[ xX]\] /, '') || '체크 항목'}</label>)}</div>}
          <textarea ref={capture(block.id)} aria-label={{
            paragraph: '문단', heading: '제목 블록', bullet: '글머리 목록', checklist: '체크리스트 내용',
            callout: '콜아웃 본문', quote: '인용 본문', code: '코드 본문', raw: 'Markdown 원문',
          }[block.kind]} placeholder={block.kind === 'paragraph' && doc.blocks.length === 1 ? '내용을 쓰거나 / 를 입력하세요' : undefined}
          rows={block.kind === 'code' ? 3 : 1}
          value={menu?.id === block.id ? menu.value : block.text}
          onKeyDown={event => keyDown(event, block)}
          onBlur={event => {
            if (menu?.id === block.id && !event.currentTarget.parentElement?.contains(event.relatedTarget)) {
              if (!filtered.length && menu.value.length > 1) update(block.id, { text: menu.value })
              setMenu(undefined)
            }
          }}
          onChange={event => {
            const text = event.target.value
            if (menu?.id === block.id && text.startsWith('/') && !/[/\\.:\n]/.test(text.slice(1))) {
              setMenu({ ...menu, value: text, index: 0 })
            } else {
              setMenu(undefined)
              update(block.id, { text: block.kind === 'heading' ? text.replace(/\n/g, ' ') : text })
            }
          }} />
        </>}
        {menu?.id === block.id && <div className="command-menu" role="listbox" aria-label="블록 명령">
          {filtered.length ? filtered.map(({ kind, label, icon: Icon }, index) =>
            <button type="button" role="option" aria-selected={index === menu.index} key={kind}
              ref={index === menu.index ? selectedCommand : undefined}
              onMouseDown={event => event.preventDefault()} onClick={() => void select(kind, block.id)}>
              <Icon size={17} />{label}
            </button>) : <span>일치하는 명령이 없습니다.</span>}
        </div>}
      </div>)}
    </fieldset>
    <input type="file" ref={fileInput} hidden onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      void upload(file)
    }} />
    {busy && <p role="status">첨부 파일 처리 중…</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {preview && <AttachmentPreview preview={preview} onClose={() => setPreview(undefined)} />}
    {picker && <div className="picker" onKeyDown={event => {
      if (event.key === 'Escape') {
        setFocus({ id: picker.id })
        setPicker(undefined)
      }
    }}>
      <div className="picker-heading"><strong>첨부 파일 찾기</strong><button className="button small" onClick={() => {
        setFocus({ id: picker.id })
        setPicker(undefined)
      }}>닫기</button></div>
      <input autoFocus aria-label="파일 이름 검색" placeholder="파일 이름 검색" value={search} onChange={event => setSearch(event.target.value)} />
      <div className="picker-results">
        {picker.names.filter(name => name.toLowerCase().includes(search.toLowerCase())).map(name =>
          <button className="button quiet" key={name} onClick={() => {
            replace(picker.id, 'attachment', name, name)
            setPicker(undefined)
          }}><File size={16} /> {name}</button>)}
        {!picker.names.some(name => name.toLowerCase().includes(search.toLowerCase())) && <p>일치하는 파일이 없습니다.</p>}
      </div>
    </div>}
  </div>
}
