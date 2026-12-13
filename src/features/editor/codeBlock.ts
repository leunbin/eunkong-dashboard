import { common, createLowlight } from 'lowlight'
import type { Node } from 'prosemirror-model'
import { Plugin, TextSelection } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView, type NodeView } from 'prosemirror-view'

const syntax = createLowlight(common)
const labels = new Map(Object.entries({
  '': '일반 텍스트', javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python',
  html: 'HTML', css: 'CSS', json: 'JSON', bash: 'Bash', sql: 'SQL', yaml: 'YAML',
  markdown: 'Markdown', java: 'Java', swift: 'Swift', go: 'Go', rust: 'Rust',
  c: 'C', cpp: 'C++', csharp: 'C#', kotlin: 'Kotlin', php: 'PHP', ruby: 'Ruby',
  graphql: 'GraphQL', xml: 'XML', diff: 'Diff', scss: 'SCSS', shell: 'Shell',
}))
const aliases = new Map(Object.entries({ javascript: 'js jsx', typescript: 'ts tsx', python: 'py', markdown: 'md', yaml: 'yml', bash: 'sh' }))
type Span = { from: number; to: number; className: string }
const tokens = new WeakMap<Node, Span[]>()

function highlights(doc: Node) {
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'code_block') return
    const language = node.attrs.params.toLowerCase()
    if (!language || !syntax.registered(language) || !node.content.size) return
    let spans = tokens.get(node)
    if (!spans) {
      const tree = syntax.highlight(language, node.textContent)
      const result: Span[] = []
      let offset = 0
      function visit(children: typeof tree.children) {
        for (const child of children) {
          if (child.type === 'text') offset += child.value.length
          if (child.type !== 'element') continue
          const start = offset
          visit(child.children)
          const classes = child.properties.className
          if (Array.isArray(classes)) result.push({ from: start, to: offset, className: classes.join(' ') })
        }
      }
      visit(tree.children)
      tokens.set(node, result)
      spans = result
    }
    for (const span of spans) decorations.push(Decoration.inline(pos + 1 + span.from, pos + 1 + span.to, { class: span.className }))
  })
  return DecorationSet.create(doc, decorations)
}

export const codeColors = new Plugin<DecorationSet>({
  state: {
    init: (_, state) => highlights(state.doc),
    apply: (tr, previous) => tr.docChanged ? highlights(tr.doc) : previous,
  },
  props: { decorations(state) { return this.getState(state) } },
})

export function codeBlock(node: Node, view: EditorView, getPos: () => number | undefined): NodeView {
  const dom = document.createElement('div')
  dom.className = 'rich-code'
  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.contentEditable = 'false'
  trigger.className = 'code-language'
  trigger.setAttribute('aria-label', '코드 언어')
  trigger.setAttribute('aria-haspopup', 'listbox')
  trigger.setAttribute('aria-expanded', 'false')
  const pre = document.createElement('pre')
  const contentDOM = document.createElement('code')
  pre.append(contentDOM)
  dom.append(trigger, pre)

  let language: string
  let close: (() => void) | undefined
  function update(current: Node) {
    if (current.type !== node.type) return false
    if (language !== current.attrs.params) {
      language = current.attrs.params
      trigger.textContent = labels.get(language) ?? language
    }
    return true
  }
  update(node)

  trigger.onclick = () => {
    if (close) return close()
    if (!view.editable) return
    const menu = document.createElement('div')
    menu.className = 'code-language-menu'
    menu.popover = 'auto'
    const search = document.createElement('input')
    search.placeholder = '언어 검색'
    search.setAttribute('aria-label', search.placeholder)
    const list = document.createElement('div')
    list.setAttribute('role', 'listbox')
    list.setAttribute('aria-label', '코드 언어')
    menu.append(search, list)
    document.body.append(menu)
    trigger.setAttribute('aria-expanded', 'true')
    const options = new Map(labels)
    if (!options.has(language)) options.set(language, language)
    let index = 0

    function position() {
      const rect = trigger.getBoundingClientRect()
      const below = window.innerHeight - rect.bottom - 12
      const above = rect.top - 12
      const up = below < 280 && above > below
      menu.style.maxHeight = Math.max(80, up ? above : below) + 'px'
      menu.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - 228)) + 'px'
      menu.style.top = up ? 'auto' : rect.bottom + 4 + 'px'
      menu.style.bottom = up ? window.innerHeight - rect.top + 4 + 'px' : 'auto'
    }
    close = () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      trigger.setAttribute('aria-expanded', 'false')
      menu.remove()
      close = undefined
    }
    const cleanup = close
    menu.ontoggle = () => { if (!menu.matches(':popover-open') && close === cleanup) cleanup() }
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)

    function activate(next: number) {
      if (!list.children.length) return
      list.children[index]?.classList.remove('active')
      index = (next + list.children.length) % list.children.length
      list.children[index].classList.add('active')
      list.children[index].scrollIntoView({ block: 'nearest' })
    }
    function render() {
      const query = search.value.trim().toLowerCase()
      list.replaceChildren()
      index = 0
      for (const [value, label] of options) {
        if (!(label + ' ' + value + ' ' + (aliases.get(value) ?? '')).toLowerCase().includes(query)) continue
        const item = document.createElement('button')
        item.type = 'button'
        item.tabIndex = -1
        item.setAttribute('role', 'option')
        item.setAttribute('aria-selected', String(value === language))
        item.textContent = label
        item.onclick = () => {
          close?.()
          const pos = getPos()
          if (pos === undefined || !view.editable) return
          const tr = view.state.tr
          if (value !== language) tr.setNodeMarkup(pos, undefined, { params: value })
          if (tr.selection.$from.parent.type !== node.type || tr.selection.$from.before() !== pos)
            tr.setSelection(TextSelection.create(tr.doc, pos + 1))
          view.dispatch(tr)
          view.focus()
        }
        list.append(item)
      }
      if (!list.children.length) list.textContent = '검색 결과가 없어요'
      activate(query ? 0 : Math.max(0, Array.from(list.children).findIndex(el => el.getAttribute('aria-selected') === 'true')))
    }
    search.oninput = render
    search.onkeydown = event => {
      if (event.isComposing) return
      if (event.key === 'ArrowDown') activate(index + 1)
      else if (event.key === 'ArrowUp') activate(index - 1)
      else if (event.key === 'Enter') (list.children[index] as HTMLElement)?.click()
      else if (event.key === 'Escape' || event.key === 'Tab') { close?.(); trigger.focus() }
      else return
      event.preventDefault()
    }
    position()
    menu.showPopover({ source: trigger })
    search.focus({ preventScroll: true })
    render()
  }
  return {
    dom, contentDOM, update, destroy: () => close?.(),
    stopEvent: event => event.target === trigger,
    ignoreMutation: mutation => trigger.contains(mutation.target),
  }
}
