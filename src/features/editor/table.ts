import type { Schema } from 'prosemirror-model'
import { Selection, type Command } from 'prosemirror-state'
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable, goToNextCell, isInTable, selectedRect } from 'prosemirror-tables'
import type { EditorView, NodeView } from 'prosemirror-view'

export function createTable({ nodes }: Schema) {
  return nodes.table.create(null, Array.from({ length: 3 }, () =>
    nodes.table_row.create(null, Array.from({ length: 3 }, () => nodes.table_cell.createAndFill()!))))
}

export const nextCell: Command = (state, dispatch) => {
  if (!isInTable(state)) return false
  if (goToNextCell(1)(state, dispatch)) return true
  return addRowAfter(state, tr => {
    const { tableStart, table } = selectedRect(state)
    tr.setSelection(Selection.near(tr.doc.resolve(tableStart + table.content.size + 1)))
    dispatch?.(tr.scrollIntoView())
  })
}

export const exitTable: Command = (state, dispatch) => {
  if (!isInTable(state)) return false
  const { tableStart, table } = selectedRect(state)
  const pos = tableStart + table.content.size + 1
  const tr = state.tr
  if (tr.doc.resolve(pos).nodeAfter?.type !== state.schema.nodes.paragraph)
    tr.insert(pos, state.schema.nodes.paragraph.create())
  dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve(pos))).scrollIntoView())
  return true
}

const actions: [string, Command][] = [
  ['＋ 행 추가', addRowAfter], ['＋ 열 추가', addColumnAfter],
  ['행 삭제', deleteRow], ['열 삭제', deleteColumn], ['표 삭제', deleteTable],
]

export function tableView(view: EditorView): NodeView {
  const dom = document.createElement('div')
  dom.className = 'rich-table'
  const toolbar = document.createElement('div')
  toolbar.contentEditable = 'false'
  toolbar.className = 'rich-table-actions'
  for (const [label, command] of actions) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.onmousedown = event => event.preventDefault()
    button.onclick = () => {
      if (!view.editable || !isInTable(view.state)) return
      command(view.state, view.dispatch)
      view.focus()
    }
    toolbar.append(button)
  }
  const table = document.createElement('table')
  const contentDOM = table.createTBody()
  dom.append(table, toolbar)
  return { dom, contentDOM, stopEvent: event => toolbar.contains(event.target as Node) }
}
