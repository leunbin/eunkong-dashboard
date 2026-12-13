import { goToNextCell, isInTable, tableEditing } from 'prosemirror-tables'
import 'prosemirror-tables/style/tables.css'
import { createTable, exitTable, nextCell, tableView } from './table'
import { useLayoutEffect, useRef, useState } from 'react'
import { baseKeymap, chainCommands, exitCode, setBlockType, toggleMark } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import type { Node } from 'prosemirror-model'
import { EditorState, NodeSelection, Selection } from 'prosemirror-state'
import { liftListItem, sinkListItem, splitListItem } from 'prosemirror-schema-list'
import { Decoration, DecorationSet, EditorView, type NodeView } from 'prosemirror-view'
import 'prosemirror-view/style/prosemirror.css'
import { SlashMenu } from './SlashMenu'
import { AttachmentPreview, imageObjectUrl, imageType, previewFile, type Preview } from './AttachmentPreview'
import { readRichDocument, richSchema, workspaceLinkPath, writeRichDocument } from './richMarkdown'
import { type Vault } from '../../storage/types'
import { copyAttachment, listWorkspaceFiles, readWorkspaceFile, type WorkspaceFile } from '../../storage/attachments'

const nodes = richSchema.nodes
const p = () => nodes.paragraph.create()
const commands = [
  { name: '문단', aliases: 'paragraph', create: p },
  { name: '제목', aliases: 'heading', create: () => nodes.heading.create({ level: 2 }) },
  { name: '글머리 목록', aliases: 'bullet list', create: () => nodes.bullet_list.create(null, nodes.list_item.create(null, p())) },
  { name: '체크리스트', aliases: 'checklist task', create: () => nodes.task_list.create(null, nodes.task_item.create(null, p())) },
  { name: '표', aliases: 'table 테이블', create: () => createTable(richSchema), cursor: 4 },
  { name: '콜아웃', aliases: 'callout note', create: () => nodes.callout.create(null, [nodes.callout_title.create(null, richSchema.text('참고')), p()]), cursor: 6 },
  { name: '인용', aliases: 'quote', create: () => nodes.blockquote.create(null, p()) },
  { name: '코드', aliases: 'code', create: () => nodes.code_block.create({ params: '' }) },
  { name: '이미지 첨부', aliases: 'image attachment', action: 'upload' },
  { name: '파일 경로', aliases: 'file path', action: 'browse' },
] as const

type Range = { from: number; to: number }
type Popup = { left: number; top: number; maxHeight: number }
type Mention = { name:string; href:string }
type Command = typeof commands[number] | Mention
type Menu = Range & Popup & { index: number; options: Command[] }
type FilePicker = { range: Range; popup: Popup; files?: WorkspaceFile[]; index: number }
type Props = { floatingFormat?: boolean; mentions?: Mention[]; onMention?:(href:string)=>void; vault: Vault; value: string; relativeRoot: string; onChange: (value: string) => void; onBusy: (busy: boolean) => void }

function positionPopup(rect: { top: number; bottom: number; left: number }, height: number, width: number): Popup {
  const viewport = window.visualViewport
  const minY = (viewport?.offsetTop ?? 0) + 8
  const maxY = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight) - 8
  const below = maxY - rect.bottom - 4
  const above = rect.top - minY - 4
  const placeAbove = below < height && above > below
  const maxHeight = Math.max(36, Math.min(height, placeAbove ? above : below))
  return {
    left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    top: placeAbove ? Math.max(minY, rect.top - 4 - maxHeight) : Math.max(minY, Math.min(rect.bottom + 4, maxY - maxHeight)),
    maxHeight,
  }
}

function revealSelected(list: HTMLElement | null) {
  const selected = list?.querySelector('[aria-selected="true"]')
  if (!list || !selected) return
  const viewport = list.getBoundingClientRect()
  const item = selected.getBoundingClientRect()
  if (item.bottom > viewport.bottom) list.scrollTop += item.bottom - viewport.bottom + 5
  else if (item.top < viewport.top) list.scrollTop -= viewport.top - item.top + 5
}

function attachmentView(node: Node, root: FileSystemDirectoryHandle, open: () => void): NodeView {
  const dom = document.createElement(node.attrs.image ? 'button' : 'a')
  if (dom instanceof HTMLButtonElement) {
    dom.type = 'button'
    dom.className = 'rich-attachment rich-image-attachment'
    dom.setAttribute('aria-label', '첨부 열기 ' + node.attrs.label)
  } else {
    dom.className = 'rich-file-link'
    dom.href = '#첨부/' + workspaceLinkPath(node.attrs.path)
  }
  dom.textContent = node.attrs.label
  dom.onclick = event => {
    event.preventDefault()
    open()
  }
  dom.onauxclick = event => event.preventDefault()
  let url: string | undefined
  let disposed = false

  if (node.attrs.image) {
    void readWorkspaceFile(root, node.attrs.path).then(file => {
      if (disposed) return
      url = imageObjectUrl(file)
      if (!url) return
      const image = document.createElement('img')
      image.alt = node.attrs.label
      image.decoding = 'async'
      image.onload = () => { if (!disposed) dom.replaceChildren(image) }
      image.src = url
    }).catch(() => {})
  }

  return {
    dom,
    ignoreMutation: mutation => mutation.type !== 'selection',
    destroy() {
      disposed = true
      if (url) URL.revokeObjectURL(url)
    },
  }
}

function deleteCallout(view: EditorView, direction: 'Backspace' | 'Delete') {
  const { selection, tr, doc } = view.state
  if (selection instanceof NodeSelection && selection.node.type === nodes.callout) {
    tr.deleteSelection()
    view.dispatch(tr.scrollIntoView())
    return true
  }
  if (!selection.empty) return false
  const { $from } = selection

  for (let depth = $from.depth - 1; depth > 0; depth--) {
    const callout = $from.node(depth)
    if (callout.type !== nodes.callout) continue
    const body = callout.lastChild
    const blankBody = callout.childCount === 2 && body?.type === nodes.paragraph && !body.content.size
    const atTitleStart = $from.parent.type === nodes.callout_title && $from.parentOffset === 0
    if (direction !== 'Backspace' || (!atTitleStart && !(blankBody && $from.parent === body))) return false

    const pos = $from.before(depth)
    const title = callout.firstChild?.textContent
    if (blankBody && (!title || title === '참고')) {
      tr.replaceWith(pos, $from.after(depth), p())
      tr.setSelection(Selection.near(tr.doc.resolve(pos + 1)))
    } else {
      tr.setSelection(NodeSelection.create(doc, pos))
    }
    view.dispatch(tr.scrollIntoView())
    return true
  }

  if (!$from.depth || !$from.parent.isTextblock) return false
  const before = direction === 'Backspace'
  if ($from.parentOffset !== (before ? 0 : $from.parent.content.size)) return false
  const boundary = doc.resolve(before ? $from.before() : $from.after())
  const adjacent = before ? boundary.nodeBefore : boundary.nodeAfter
  if (adjacent?.type !== nodes.callout) return false
  const pos = before ? boundary.pos - adjacent.nodeSize : boundary.pos
  view.dispatch(tr.setSelection(NodeSelection.create(doc, pos)).scrollIntoView())
  return true
}

function nodeControl(node: Node, view: EditorView, getPos: () => number | undefined): NodeView {
  const task = node.type === nodes.task_item
  const dom = document.createElement(task ? 'li' : 'div')
  dom.className = task ? 'rich-task-item' : 'rich-code'
  const control = document.createElement(task ? 'input' : 'select')
  control.contentEditable = 'false'
  control.setAttribute('aria-label', task ? '체크 항목 완료' : '코드 언어')
  const contentDOM = document.createElement(task ? 'div' : 'code')
  if (control instanceof HTMLInputElement) {
    control.type = 'checkbox'
    dom.append(control, contentDOM)
  } else {
    const pre = document.createElement('pre')
    pre.append(contentDOM)
    dom.append(control, pre)
  }

  function update(current: Node) {
    if (current.type !== node.type) return false
    if (control instanceof HTMLInputElement) control.checked = current.attrs.checked
    else {
      const languages = new Set(['', 'javascript', 'typescript', 'python', 'html', 'css', 'json', 'bash', 'sql', 'yaml', 'markdown', 'java', 'swift', 'go', 'rust', current.attrs.params || ''])
      control.replaceChildren(...[...languages].map(language => new Option(language || '언어 선택', language)))
      control.value = current.attrs.params || ''
    }
    return true
  }

  control.onchange = () => {
    const pos = getPos()
    if (pos === undefined) return
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, control instanceof HTMLInputElement
      ? { checked: control.checked } : { params: control.value }))
  }
  update(node)
  return { dom, contentDOM, update, stopEvent: event => event.target === control, ignoreMutation: mutation => control.contains(mutation.target) }
}

function sourceDisclosure(): NodeView {
  const dom = document.createElement('details')
  dom.className = 'rich-raw'
  const summary = document.createElement('summary')
  summary.textContent = '지원 범위 밖의 서식 · 원문 보기'
  summary.contentEditable = 'false'
  const contentDOM = document.createElement('pre')
  contentDOM.setAttribute('aria-label', 'Markdown 원문')
  dom.append(summary, contentDOM)
  return {
    dom, contentDOM,
    stopEvent: event => event.target instanceof globalThis.Node && summary.contains(event.target),
    ignoreMutation: mutation => mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
  }
}

export function DocumentBody(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const callbacks = useRef(props)
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadRange = useRef<Range | null>(null)
  const menuRef = useRef<Menu | undefined>(undefined)
  const menuElement = useRef<HTMLDivElement>(null)
  const fileList = useRef<HTMLDivElement>(null)
  const editable = useRef(true)
  const [format,setFormat] = useState<{left:number;top:number;active:string[]}>()
  useLayoutEffect(() => {
    if (!props.floatingFormat) return
    function position() {
      const view = viewRef.current
      const selection = window.getSelection()
      if (!view?.hasFocus() || !selection?.rangeCount || selection.isCollapsed ||
          !view.dom.contains(selection.anchorNode) || !view.dom.contains(selection.focusNode) ||
          view.state.selection instanceof NodeSelection || view.state.selection.$from.parent.type.spec.code) {
        setFormat(undefined)
        return
      }
      const rect = selection.getRangeAt(0).getBoundingClientRect()
      if (rect.bottom < 0 || rect.top > innerHeight) return setFormat(undefined)
      const {from,to} = view.state.selection
      setFormat({
        left: Math.max(8,Math.min(innerWidth-124,rect.left+rect.width/2-58)),
        top: rect.top > 106 ? rect.top-48 : Math.min(innerHeight-48,rect.bottom+8),
        active: ['strong','em','code'].filter(mark => view.state.doc.rangeHasMark(from,to,richSchema.marks[mark]))
      })
    }
    document.addEventListener('selectionchange',position)
    document.addEventListener('focusin',position)
    window.addEventListener('scroll',position,true)
    window.addEventListener('resize',position)
    return () => {
      document.removeEventListener('selectionchange',position)
      document.removeEventListener('focusin',position)
      window.removeEventListener('scroll',position,true)
      window.removeEventListener('resize',position)
    }
  },[props.floatingFormat])
  const [menu, setMenu] = useState<Menu>()
  const [picker, setPicker] = useState<FilePicker>()
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Preview>()

  const filteredFiles = picker?.files?.filter(file =>
    (file.title + ' ' + file.path.join('/')).normalize('NFC').toLowerCase().includes(query.normalize('NFC').toLowerCase())) ?? []

  useLayoutEffect(() => { callbacks.current = props }, [props])
  useLayoutEffect(() => { revealSelected(menuElement.current) }, [menu])
  useLayoutEffect(() => { revealSelected(fileList.current) }, [picker?.index, query])
  const pickerRange = picker?.range
  useLayoutEffect(() => {
    if (!pickerRange) return
    const viewport = window.visualViewport
    function reposition() {
      const view = viewRef.current
      if (!view || !pickerRange) return
      const popup = positionPopup(view.coordsAtPos(pickerRange.from + 1), 300, 330)
      setPicker(current => current?.range === pickerRange ? { ...current, popup } : current)
    }
    viewport?.addEventListener('resize', reposition)
    viewport?.addEventListener('scroll', reposition)
    return () => {
      viewport?.removeEventListener('resize', reposition)
      viewport?.removeEventListener('scroll', reposition)
    }
  }, [pickerRange])

  function showMenu(next?: Menu) {
    menuRef.current = next
    setMenu(next)
  }

  function lockEditor(locked: boolean) {
    editable.current = !locked
    viewRef.current?.setProps({ editable: () => editable.current })
    callbacks.current.onBusy(locked)
  }

  function insert(range: Range, node: Node, inner?: number) {
    const view = viewRef.current
    if (!view) return
    const tr = view.state.tr.replaceRangeWith(range.from, range.to, node)
    if (tr.doc.lastChild?.type !== nodes.paragraph) tr.insert(tr.doc.content.size, p())
    const pos = inner === undefined ? tr.mapping.map(range.to, 1) : range.from + inner
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size))))
    view.dispatch(tr.scrollIntoView())
    view.focus()
  }

  function startUpload(range: Range) {
    uploadRange.current = range
    fileInput.current?.click()
  }

  async function choose(command: Command, range: Range) {
    showMenu()
    setError('')
    if ('href' in command) {
      const view = viewRef.current
      if (!view) return
      const link = richSchema.marks.link.create({href:command.href})
      const text = richSchema.text('@'+command.name,[link])
      const tr = view.state.tr.replaceWith(range.from,range.to,[text,richSchema.text(' ')])
      view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(range.from+text.nodeSize+1))).scrollIntoView())
      view.focus()
      return
    }
    if ('create' in command) {
      insert(range, command.create(), 'cursor' in command ? command.cursor : 1)
    } else if (command.action === 'upload') {
      startUpload(range)
    } else {
      const view = viewRef.current
      if (!view) return
      const popup = positionPopup(view.coordsAtPos(range.from + 1), 300, 330)
      lockEditor(true)
      setQuery('')
      setPicker({ range, popup, index: 0 })
      try {
        const files = await listWorkspaceFiles(callbacks.current.vault.root)
        setPicker(current => current?.range === range ? { ...current, files } : current)
      } catch {
        setPicker(current => current?.range === range ? { ...current, files: [] } : current)
        setError('저장 폴더의 파일을 읽을 수 없습니다.')
      }
    }
  }

  useLayoutEffect(() => {
    if (!host.current) return
    const view = new EditorView(host.current, {
      state: EditorState.create({
        schema: richSchema,
        doc: readRichDocument(callbacks.current.value, callbacks.current.relativeRoot),
        plugins: [
          history(),
          keymap({
            'Mod-z': undo, 'Mod-Shift-z': redo, 'Mod-y': redo,
            'Mod-b': toggleMark(richSchema.marks.strong),
            'Mod-i': toggleMark(richSchema.marks.em),
            'Mod-Enter': chainCommands(exitTable, exitCode),
            'Shift-Enter': (state, dispatch) => {
              if (state.selection.$from.parent.type.spec.code) return false
              if (dispatch) dispatch(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView())
              return true
            },
            'Enter': chainCommands(nextCell, splitListItem(nodes.task_item, { checked: false }), splitListItem(nodes.list_item)),
            'Tab': chainCommands(nextCell, sinkListItem(nodes.task_item), sinkListItem(nodes.list_item)),
            'Shift-Tab': chainCommands(goToNextCell(-1), liftListItem(nodes.task_item), liftListItem(nodes.list_item)),
          }),
          keymap(baseKeymap),
          tableEditing(),
        ],
      }),
      attributes: { class: 'rich-editor', role: 'textbox', 'aria-label': '본문', 'aria-multiline': 'true', 'data-placeholder': '내용을 입력하세요' },
      decorations(state) {
        const { $from } = state.selection
        for (let depth = $from.depth; depth > 0; depth--) {
          if ($from.node(depth).type === nodes.table)
            return DecorationSet.create(state.doc, [Decoration.node($from.before(depth), $from.after(depth), { class: 'active' })])
        }
        return null
      },
      nodeViews: {
        table: (_, view) => tableView(view),
        task_item: nodeControl, code_block: nodeControl, raw_source: sourceDisclosure,
        attachment: node => attachmentView(node, callbacks.current.vault.root, () => {
          setError('')
          void readWorkspaceFile(callbacks.current.vault.root, node.attrs.path).then(previewFile).then(setPreview)
            .catch(() => setError('첨부 파일을 열 수 없습니다.'))
        }),
      },
      dispatchTransaction(tr) {
        const next = view.state.apply(tr)
        view.updateState(next)
        if (!tr.docChanged) {
          if (menuRef.current && tr.selectionSet) showMenu()
          return
        }
        callbacks.current.onChange(writeRichDocument(next.doc, callbacks.current.relativeRoot))
        const { $from, empty } = next.selection
        const mentions = callbacks.current.mentions
        if (mentions && empty && $from.parent.isTextblock && !$from.parent.type.spec.code) {
          const match = $from.parent.textBetween(0,$from.parentOffset,'',' ').match(/(?:^|\s)@([^@\s]*)$/)
          if (match) {
            const options = mentions.filter(m => m.name.toLowerCase().includes(match[1].toLowerCase()))
            if (options.length) {
              showMenu({options,index:0,from:$from.pos-match[1].length-1,to:$from.pos,
                ...positionPopup(view.coordsAtPos($from.pos),Math.min(224,options.length*34+12),210)})
              return
            }
          }
        }
        const text = $from.parent.textContent
        if (isInTable(next) || !editable.current || !empty || $from.parent.type !== nodes.paragraph ||
            $from.parentOffset !== text.length || !/^\/[^/\\.:\n]*$/.test(text)) {
          if (menuRef.current) showMenu()
          return
        }
        const query = text.slice(1).toLowerCase().replaceAll(' ', '')
        const options = commands.filter(item => ($from.depth === 1 || item.name !== '표') && (item.name + item.aliases).toLowerCase().replaceAll(' ', '').includes(query))
        if (!options.length) { showMenu(); return }
        showMenu({ options, index: 0, from: $from.before(), to: $from.after(),
          ...positionPopup(view.coordsAtPos($from.start()), Math.min(224, options.length * 34 + 12), 210) })
      },
      handleTextInput(view, from, to, text) {
        const at = view.state.doc.resolve(from)
        if (isInTable(view.state) || from !== to || at.parent.type !== nodes.paragraph || at.parentOffset !== at.parent.content.size) return false
        const prefix = at.parent.textContent + text
        const heading = prefix.match(/^(#{1,6}) $/)
        const fence = prefix.match(/^(?:```|~~~)([\w+#.-]*) $/)
        const node = heading ? nodes.heading.create({ level: heading[1].length })
          : fence ? nodes.code_block.create({ params: fence[1] })
          : prefix === '> ' ? nodes.blockquote.create(null, p())
          : /^[-*+] $/.test(prefix) ? nodes.bullet_list.create(null, nodes.list_item.create(null, p()))
          : undefined
        if (!node) return false
        insert({ from: at.before(), to: at.after() }, node, 1)
        return true
      },
      handleKeyDown(view, event) {
        if (event.isComposing) return false
        const current = menuRef.current
        if (!current) {
          const { selection } = view.state
          if (event.key === 'Backspace' && selection.empty && selection.$from.parent.type === nodes.heading &&
              selection.$from.parent.content.size === 0) {
            return setBlockType(nodes.paragraph)(view.state, view.dispatch)
          }
          return (event.key === 'Backspace' || event.key === 'Delete') && deleteCallout(view, event.key)
        }
        if (event.key === 'Escape') {
          showMenu()
          return true
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          const step = event.key === 'ArrowDown' ? 1 : -1
          showMenu({ ...current, index: (current.index + step + current.options.length) % current.options.length })
          return true
        }
        if (event.key === 'Enter' && !event.shiftKey) {
          void choose(current.options[current.index], current)
          return true
        }
        return false
      },
      handleDOMEvents: {
        click(_view, event) {
          if (event.target instanceof Element && event.target.closest('a')) {
            event.preventDefault()
            const href = event.target.closest('a')?.getAttribute('href')
            if (href?.startsWith('#project-')) callbacks.current.onMention?.(href)
            return true
          }
          return false
        },
        blur(_view, event) {
          if (!(event.relatedTarget instanceof globalThis.Node && menuElement.current?.contains(event.relatedTarget))) showMenu()
          return false
        },
      },
    })
    viewRef.current = view
    return () => { view.destroy(); viewRef.current = null }
  }, [])

  async function upload(file?: File) {
    const range = uploadRange.current
    if (!file || !range) return
    if (!imageType(file)) {
      setError('본문에 표시할 수 있는 이미지 파일을 선택해 주세요.')
      viewRef.current?.focus()
      return
    }
    lockEditor(true)
    setError('')
    try {
      const name = await copyAttachment(callbacks.current.vault, file)
      lockEditor(false)
      insert(range, nodes.attachment.create({ label: file.name, path: ['attachments', name], image: true }))
    } catch {
      setError('파일을 복사할 수 없습니다.')
      lockEditor(false)
    }
  }

  function closePicker() {
    setPicker(undefined)
    lockEditor(false)
    viewRef.current?.focus()
  }

  async function insertWorkspaceLink(file: WorkspaceFile, range: Range) {
    setPicker(undefined)
    try {
      await readWorkspaceFile(callbacks.current.vault.root, file.path)
      lockEditor(false)
      insert(range, nodes.attachment.create({ label: file.title, path: file.path }))
    } catch {
      lockEditor(false)
      viewRef.current?.focus()
      setError('선택한 파일을 읽을 수 없습니다.')
    }
  }

  return <div className="rich-document">
    <div ref={host} />
    {format && !menu && !picker && <div className="dev-format" role="group" aria-label="글자 서식"
      style={{left:format.left,top:format.top}} onMouseDown={e => e.preventDefault()}>
      {Object.entries({strong:'굵게',em:'기울임',code:'인라인 코드'}).map(([mark,title]) =>
        <button key={mark} type="button" title={title} aria-label={title} aria-pressed={format.active.includes(mark)}
          onClick={() => {
            const view = viewRef.current
            if (!view) return
            toggleMark(richSchema.marks[mark])(view.state,view.dispatch)
            const {from,to} = view.state.selection
            setFormat({...format,active:Object.keys(richSchema.marks).filter(name =>
              view.state.doc.rangeHasMark(from,to,richSchema.marks[name]))})
          }}>{mark === 'strong' ? <b>B</b> : mark === 'em' ? <i>I</i> : '<>'}</button>)}
    </div>}
    {menu && <SlashMenu element={menuElement} left={menu.left} top={menu.top} maxHeight={menu.maxHeight}
      options={menu.options} selectedIndex={menu.index} onChoose={command => void choose(command, menu)} />}
    <input hidden type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp,.ico" ref={fileInput} onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      void upload(file)
    }} />
    {picker && <div className="rich-file-picker" style={picker.popup} onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
        setPicker(undefined)
        lockEditor(false)
      }
    }}>
      <input autoFocus role="combobox" aria-label="파일 이름 검색" aria-expanded="true" aria-controls="workspace-files"
        aria-activedescendant={filteredFiles[picker.index] ? 'workspace-file-' + picker.index : undefined}
        placeholder="파일 이름 또는 경로 검색" value={query} onChange={event => {
          setQuery(event.target.value)
          setPicker(current => current && { ...current, index: 0 })
        }} onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') {
            event.preventDefault()
            closePicker()
          } else if (filteredFiles.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault()
            const step = event.key === 'ArrowDown' ? 1 : -1
            setPicker(current => current && { ...current, index: (current.index + step + filteredFiles.length) % filteredFiles.length })
          } else if (event.key === 'Enter' && filteredFiles[picker.index]) {
            event.preventDefault()
            void insertWorkspaceLink(filteredFiles[picker.index], picker.range)
          }
        }} />
      <div className="rich-file-results" id="workspace-files" ref={fileList} role="listbox" aria-label="저장 폴더 파일">
        {filteredFiles.map((file, index) => <button type="button" key={file.path.join('/')} role="option"
          id={'workspace-file-' + index} title={file.path.join('/')} aria-label={file.title} aria-selected={index === picker.index}
          onMouseDown={event => event.preventDefault()} onClick={() => void insertWorkspaceLink(file, picker.range)}>
          <strong>{file.title}</strong>
          {file.path.length > 1 && <small>{file.path[0] === '업무' && /^\d{4,}$/.test(file.path[1]) ? '업무' : file.path.slice(0, -1).join('/')}/</small>}
        </button>)}
        {!filteredFiles.length && <span role="status">{picker.files ? '일치하는 파일이 없습니다.' : '파일을 불러오는 중…'}</span>}
      </div>
    </div>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {preview && <AttachmentPreview preview={preview} onClose={() => setPreview(undefined)} />}
  </div>
}
