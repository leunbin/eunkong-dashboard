import MarkdownIt from 'markdown-it'

const markdown = new MarkdownIt({ html: true })
export type Kind = 'paragraph' | 'heading' | 'bullet' | 'checklist' | 'callout' | 'quote' | 'code' | 'attachment' | 'raw'
export type Block = {
  id: string
  kind: Kind
  text: string
  detail: string
  gap: string
  original?: string
}
export type DocumentBlocks = { blocks: Block[]; tail: string }

export function makeBlock(kind: Kind = 'paragraph', text = '', detail = '', gap = '\n\n'): Block {
  return { id: crypto.randomUUID(), kind, text, detail, gap }
}

function encodeName(name: string) {
  return encodeURIComponent(name).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase())
}

function parseBlock(raw: string, token: ReturnType<typeof markdown.parse>[number], gap: string, attachmentPrefix: string): Block {
  const source = raw.replace(/\r\n/g, '\n')
  let block = makeBlock('raw', raw, '', gap)
  const heading = source.match(/^(#{1,6})(?:[ \t]+([^\n]*))?$/)
  const attachment = source.match(/^\[((?:\\.|[^\]\\])+)\]\(<?((?:\.\.\/)+attachments\/)([^/<>]+?)>?\)$/)
  if (token.type === 'table_open') {
    block.detail = 'table'
  } else if (attachment && attachment[2] === attachmentPrefix && token.type === 'paragraph_open') {
    try {
      const name = decodeURIComponent(attachment[3])
      if (name && !/[\\/\u0000]/.test(name) && name !== '.' && name !== '..') {
        block = makeBlock('attachment', attachment[1].replace(/\\([\\\[\]])/g, '$1'), name, gap)
      }
    } catch {
      // Preserve malformed links as source.
    }
  } else if (heading && token.type === 'heading_open') {
    block = makeBlock('heading', heading[2] ?? '', String(heading[1].length), gap)
  } else if (token.type === 'fence' && /^[\w+#.-]*$/.test(token.info.trim()) &&
      /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n? {0,3}(?:`{3,}|~{3,})[ \t]*$/.test(source)) {
    block = makeBlock('code', token.content.replace(/\n$/, ''), token.info.trim(), gap)
  } else if (token.type === 'blockquote_open' && source.split('\n').every(line => /^>($| )/.test(line))) {
    const lines = source.split('\n').map(line => line.replace(/^> ?/, ''))
    const callout = lines[0].match(/^\[!NOTE\](?: (.*))?$/i)
    block = callout ? makeBlock('callout', lines.slice(1).join('\n'), callout[1] ?? '', gap)
      : makeBlock('quote', lines.join('\n'), '', gap)
  } else if (token.type === 'bullet_list_open') {
    const lines = source.split('\n')
    if (lines.every(line => /^[-+*] \[[ xX]\] /.test(line))) {
      block = makeBlock('checklist', lines.map(line => line.slice(2)).join('\n'), '', gap)
    } else if (lines.every(line => /^[-+*] (?!\[[ xX]\] )/.test(line))) {
      block = makeBlock('bullet', lines.map(line => line.slice(2)).join('\n'), '', gap)
    } else {
      // Loose and nested lists need the full Markdown structure in the rich editor.
      block.detail = 'bullet_list'
    }
  } else if (token.type === 'paragraph_open' && !/(^|\n)(?:%%|\[\^)|!\[|\[\[|\]\[|<[^>]+>|\$\$/.test(source)) {
    block = makeBlock('paragraph', source, '', gap)
  }
  return { ...block, original: raw }
}

export function readBody(body: string, attachmentPrefix = '../attachments/'): DocumentBlocks {
  const lineStarts = [0]
  for (const match of body.matchAll(/\n/g)) lineStarts.push(match.index + 1)
  const ranges = markdown.parse(body, {}).filter(token => token.level === 0 && token.map)
  const blocks: Block[] = []
  let offset = 0

  for (const token of ranges) {
    const [first, last] = token.map!
    const start = lineStarts[first]
    let end = lineStarts[last] ?? body.length
    if (body[end - 1] === '\n') end--
    if (body[end - 1] === '\r') end--
    if (start < offset || end <= start) continue
    const gap = body.slice(offset, start)
    if (/\S/.test(gap)) {
      blocks.push(makeBlock('raw', gap, '', ''))
      blocks.push(parseBlock(body.slice(start, end), token, '', attachmentPrefix))
    } else {
      blocks.push(parseBlock(body.slice(start, end), token, gap, attachmentPrefix))
    }
    offset = end
  }

  let tail = body.slice(offset)
  if (/\S/.test(tail)) {
    blocks.push(makeBlock('raw', tail, '', ''))
    tail = ''
  }
  if (!blocks.length) blocks.push(makeBlock('paragraph', '', '', ''))
  else if (blocks.at(-1)?.kind !== 'paragraph') blocks.push(makeBlock())
  return { blocks, tail }
}

function renderBlock(block: Block, attachmentPrefix: string) {
  if (block.original !== undefined) return block.original
  const { text, detail } = block
  const lines = text.split('\n')
  switch (block.kind) {
    case 'heading': return '#'.repeat(Number(detail) || 2) + ' ' + text
    case 'bullet': return lines.map(line => '- ' + line).join('\n')
    case 'checklist': return lines.map(line => '- ' + (/^\[[ xX]\] /.test(line) ? line : '[ ] ' + line)).join('\n')
    case 'quote': return lines.map(line => line ? '> ' + line : '>').join('\n')
    case 'callout': return '> [!NOTE]' + (detail ? ' ' + detail : '') + '\n' + lines.map(line => line ? '> ' + line : '>').join('\n')
    case 'code': {
      const fence = '`'.repeat(Math.max(3, ...Array.from(text.matchAll(/`+/g), match => match[0].length + 1)))
      return fence + detail + '\n' + text + '\n' + fence
    }
    case 'attachment': return '[' + (text.trim() || detail).replace(/[\\\[\]]/g, '\\$&') + '](' + attachmentPrefix + encodeName(detail) + ')'
    default: return text
  }
}

export function writeBody(document: DocumentBlocks, attachmentPrefix = '../attachments/') {
  return document.blocks.map(block => {
    const content = renderBlock(block, attachmentPrefix)
    return content ? block.gap + content : ''
  }).join('') + document.tail
}
