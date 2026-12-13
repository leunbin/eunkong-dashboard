import type { Card, Category } from '../storage/types'

export type DocumentRoute = { kind: 'number'; number: string; path: string[] } |
  { kind: 'new'; path: string[] } | { kind: 'legacy' | 'note'; path: string[]; id: string }

const workPath = (number: string, path: string[]) => '#/업무/' + [number, ...path.map(encodeURIComponent)].join('/')

export function documentRoute(): DocumentRoute | undefined {
  try {
    const [section, ...parts] = location.hash.slice(2).split('/').map(decodeURIComponent)
    if (section === '업무' && parts[0] === 'new') return { kind: 'new', path: parts.slice(1) }
    if (section === '업무' && /^\d{4,}$/.test(parts[0])) return { kind: 'number', number: parts[0], path: parts.slice(1) }
    const id = parts.at(-1)
    if (section === '프로젝트문서' && parts.length > 1 && id && /^[a-zA-Z0-9_-]+$/.test(id))
      return { kind: 'note', id, path: parts.slice(0, -1) }
    if (section === '문서' && id && /^[a-zA-Z0-9_-]+$/.test(id)) return { kind: 'legacy', id, path: parts.slice(0, -1) }
  } catch {
    return undefined
  }
}

export function draftPath(card: Card, category?: Category) {
  if (card.workNumber) return workPath(card.workNumber, category?.path ?? [])
  const path = (category?.path ?? []).map(encodeURIComponent)
  if (card.source === null) return '#/업무/new' + (path.length ? '/' + path.join('/') : '')
  return '#/문서/' + [...path, card.id].join('/')
}
