import MarkdownIt from 'markdown-it'
import { tableNodes } from 'prosemirror-tables'
import { MarkdownParser, defaultMarkdownParser, defaultMarkdownSerializer, MarkdownSerializer, schema as markdownSchema } from 'prosemirror-markdown'
import { Schema, type Node, type NodeSpec } from 'prosemirror-model'
import { readBody } from './markdown'
import { isWorkspacePath } from '../../storage/attachments'

export function workspaceLinkPath(path: string[]) {
  return path.map(name => encodeURIComponent(name).replace(/[!'()*]/g, char =>
    '%' + char.charCodeAt(0).toString(16).toUpperCase())).join('/')
}

export const richSchema = new Schema({
  nodes: markdownSchema.spec.nodes.append({
    ...tableNodes({ tableGroup: 'block', cellContent: 'paragraph', cellAttributes: {} }),
    callout: { group: 'block', content: 'callout_title block+', defining: true,
      toDOM: () => ['aside', { class: 'rich-callout' }, 0] },
    callout_title: { content: 'inline*', toDOM: () => ['div', { class: 'rich-callout-title' }, 0] },
    task_list: { group: 'block', content: 'task_item+', toDOM: () => ['ul', { class: 'rich-task-list' }, 0] },
    task_item: { content: 'paragraph block*', defining: true, attrs: { checked: { default: false } },
      toDOM: node => ['li', { 'data-checked': String(node.attrs.checked) }, ['div', 0]] },
    attachment: { group: 'block', atom: true, attrs: { path: {}, label: {}, image: { default: false } },
      toDOM: node => ['a', { href: '../../' + workspaceLinkPath(node.attrs.path) }, node.attrs.label] },
    raw_source: { group: 'block', content: 'text*', code: true, marks: '',
      toDOM: () => ['pre', { class: 'rich-raw', 'aria-label': '지원 범위 밖의 Markdown 원문' }, 0] },
  } satisfies Record<string, NodeSpec>).update('image', {
    ...markdownSchema.nodes.image.spec,
    toDOM: node => ['span', { class: 'rich-image-reference' }, node.attrs.alt || '이미지'],
  }),
  marks: markdownSchema.spec.marks,
})

const n = richSchema.nodes

const tableMarkdown = new MarkdownIt('commonmark', { html: false }).enable('table')
tableMarkdown.inline.ruler.before('html_inline', 'cell_break', (state, silent) => {
  if (!state.src.startsWith('<br>', state.pos)) return false
  if (!silent) state.push('hardbreak', 'br', 0)
  state.pos += 4
  return true
})
tableMarkdown.core.ruler.after('inline', 'cell_paragraphs', state => {
  state.tokens = state.tokens.flatMap(token => {
    if (token.type !== 'inline') return [token]
    return [new state.Token('paragraph_open', 'p', 1), token, new state.Token('paragraph_close', 'p', -1)]
  })
})
const tableParser = new MarkdownParser(richSchema, tableMarkdown, {
  ...defaultMarkdownParser.tokens,
  table: { block: 'table' }, thead: { ignore: true }, tbody: { ignore: true },
  tr: { block: 'table_row' }, th: { block: 'table_cell' }, td: { block: 'table_cell' },
})

function paragraph(text: string) {
  return n.paragraph.create(null, text ? richSchema.text(text) : undefined)
}

function blocksFromSource(source: string) {
  const document = defaultMarkdownParser.parse(source)
  const blocks: Node[] = []
  document.forEach(node => blocks.push(richSchema.nodeFromJSON(node.toJSON())))
  return blocks
}

function inlineFromSource(source: string) {
  const first = blocksFromSource(source)[0]
  return first?.isTextblock ? first.content : source ? richSchema.text(source) : undefined
}

function taskListFromSource(source: string) {
  if (!/^ {0,3}[-+*] \[[ xX]\](?:[ \t]|$)/.test(source)) return
  const [list, extra] = blocksFromSource(source)
  if (!list || extra || list.type !== n.bullet_list) return
  const items: Node[] = []
  for (let index = 0; index < list.childCount; index++) {
    const item = list.child(index)
    const first = item.firstChild
    const match = first?.textContent.match(/^\[([ xX])\](?:[ \t]+|$)/)
    if (!first || !match) return
    items.push(n.task_item.create({ checked: match[1].toLowerCase() === 'x' },
      [n.paragraph.create(null, first.content.cut(match[0].length)), ...item.content.content.slice(1)]))
  }
  return n.task_list.create(null, items)
}

function workspaceLink(source: string, relativeRoot: string) {
  const match = source.trim().match(/^(!?)\[((?:\\.|[^\]\\])+)\]\(<?([^<>\r\n]+?)>?\)$/)
  if (!match || !match[3].startsWith(relativeRoot)) return
  try {
    const path = match[3].slice(relativeRoot.length).split('/').map(decodeURIComponent)
    if (!isWorkspacePath(path)) return
    const label = match[2].replace(/\\([\\[\]])/g, '$1')
    return n.attachment.create({ path, label, image: !!match[1] })
  } catch {
    // Leave malformed links in the original document.
  }
}

export function readRichDocument(source: string, relativeRoot: string) {
  const document = readBody(source, relativeRoot + 'attachments/')
  const blocks: Node[] = []
  for (const block of document.blocks) {
    const link = workspaceLink(block.original ?? block.text, relativeRoot)
    if (link) {
      blocks.push(link)
      continue
    }
    const taskList = taskListFromSource(block.original ?? block.text)
    if (taskList) {
      blocks.push(taskList)
      continue
    }
    switch (block.kind) {
      case 'callout':
        blocks.push(n.callout.create(null, [
          n.callout_title.create(null, inlineFromSource(block.detail)),
          ...(block.text ? blocksFromSource(block.text) : [paragraph('')]),
        ]))
        break
      case 'checklist':
        blocks.push(n.task_list.create(null, block.text.split('\n').map(line =>
          n.task_item.create({ checked: /^\[[xX]\]/.test(line) }, n.paragraph.create(null, inlineFromSource(line.replace(/^\[[ xX]\] /, '')))))))
        break
      case 'attachment':
        blocks.push(n.attachment.create({ path: ['attachments', block.detail], label: block.text }))
        break
      case 'raw':
        if (block.detail === 'bullet_list') {
          blocks.push(...blocksFromSource(block.text))
          break
        }
        if (block.detail === 'table') {
          blocks.push(...tableParser.parse(block.text).content.content)
          break
        }
        if (block.text) blocks.push(n.raw_source.create(null, richSchema.text(block.text)))
        break
      default:
        blocks.push(...(block.original ? blocksFromSource(block.original) : [paragraph(block.text)]))
    }
  }
  return n.doc.create(null, blocks.length ? blocks : [paragraph('')])
}

const richSerializers = new Map<string, MarkdownSerializer>()

function createSerializer(relativeRoot: string) {
  return new MarkdownSerializer({
  ...defaultMarkdownSerializer.nodes,
  table(state, node) {
    node.forEach((row, _, index) => {
      const cells: string[] = []
      row.forEach(cell => cells.push(defaultMarkdownSerializer.serialize(cell).replaceAll('|', '\\|').replace(/\\\n/g, '<br>')))
      state.write('| ' + cells.join(' | ') + ' |')
      state.ensureNewLine()
      if (!index) {
        state.write('|' + ' --- |'.repeat(row.childCount))
        state.ensureNewLine()
      }
    })
    state.closeBlock(node)
  },
  callout(state, node) {
    state.wrapBlock('> ', '> ', node, () => {
      state.write('[!NOTE]')
      if (node.firstChild?.content.size) {
        state.write(' ')
        state.renderInline(node.firstChild)
      }
      state.ensureNewLine()
      for (let index = 1; index < node.childCount; index++) state.render(node.child(index), node, index)
    })
  },
  task_list(state, node) {
    state.renderList(node, '  ', index => node.child(index).attrs.checked ? '- [x] ' : '- [ ] ')
  },
  task_item(state, node) { state.renderContent(node) },
  attachment(state, node) {
    const label = String(node.attrs.label).replace(/[\\[\]]/g, '\\$&')
    state.write((node.attrs.image ? '!' : '') + '[' + label + '](' + relativeRoot + workspaceLinkPath(node.attrs.path) + ')')
    state.closeBlock(node)
  },
  raw_source(state, node) {
    state.write(node.textContent)
    state.closeBlock(node)
  },
  }, defaultMarkdownSerializer.marks)
}

export function writeRichDocument(doc: Node, relativeRoot: string) {
  let serializer = richSerializers.get(relativeRoot)
  if (!serializer) {
    serializer = createSerializer(relativeRoot)
    richSerializers.set(relativeRoot, serializer)
  }
  return serializer.serialize(doc)
}
