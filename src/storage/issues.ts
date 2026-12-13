import { readProject } from '../features/projects/readProject'
import { saveNewWork, writeCard } from './cards'
import { localDay } from './dates'
import type { Card, Category, Vault } from './types'
import { setting } from './vault'

type Issue = { number: number; title: string; createdAt: string; closed: boolean; task?: string }
type Result = { items: Issue[]; latest: number; private: boolean }
type Pending = { id: string; since: string }
export type Binding = {
  directory: FileSystemDirectoryHandle
  repo: string
  push: boolean
  pull: boolean
  cursor: number
  private: boolean
  pending: Pending[]
  checked?: number
  reviewPrompt?: string
  reviewChat?: string
}

const key = 'project-issues'
const lock = 'projectdesk-issues'

async function request<T>(repo: string, after?: number, body?: object, list?: string, signal?: AbortSignal): Promise<T> {
  const query = new URLSearchParams({ repo })
  if (list) query.set("list", list)
  if (after !== undefined) query.set('after', String(after))
  const response = await fetch('/api/issues?' + query, {
    method: body ? 'POST' : 'GET', cache: 'no-store', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000),
    headers: { 'X-ProjectDesk': '1', 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'GitHub 이슈를 확인하지 못했습니다.')
  return data
}

export async function bindings() {
  return (await setting<Binding[]>(key, 'get')) ?? []
}

export async function findBinding(all: Binding[], category: Category) {
  for (const link of all) {
    if (await category.directory.isSameEntry(link.directory)) return link
  }
}

async function replace(category: Category, next?: Binding) {
  const all = await bindings()
  const previous = await findBinding(all, category)
  if (previous) all.splice(all.indexOf(previous), 1)
  if (next) all.push(next)
  await setting(key, 'set', all)
}

export function configure(category: Category, options?: { repo: string; push: boolean; pull: boolean; include: boolean; reviewPrompt: string; reviewChat: string }) {
  return navigator.locks.request(lock, async () => {
    if (!options) return replace(category)
    const repo = options.repo.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/, '').toLowerCase()
    const result = await request<Result>(repo)
    const current = await findBinding(await bindings(), category)
    const previous = current?.repo === repo ? current : undefined
    await replace(category, {
      repo, directory: category.directory, private: result.private, push: options.push, pull: options.pull,
      reviewPrompt: options.reviewPrompt.trim(), reviewChat: options.reviewChat,
      pending: options.push ? previous?.pending ?? [] : [],
      cursor: options.include ? 0 : previous?.pull && options.pull ? previous.cursor : result.latest,
    })
  })
}

export function enqueue(category: Category, card: Card) {
  return navigator.locks.request(lock, async () => {
    const link = await findBinding(await bindings(), category)
    if (!link?.push || link.pending.some(item => item.id === card.id)) return
    link.pending.push({ id: card.id, since: new Date().toISOString() })
    await replace(category, link)
  })
}

export function rebind(changes: { before: Category; after?: Category }[]) {
  return navigator.locks.request(lock, async () => {
    const all = await bindings()
    for (const change of changes) {
      const current = await findBinding(all, change.before)
      if (!current) continue
      if (change.after) current.directory = change.after.directory
      else all.splice(all.indexOf(current), 1)
    }
    await setting(key, 'set', all)
  })
}

export function syncIssues(root: Vault, category: Category, pull: boolean, changed: (card: Card) => void, held: (id: string) => boolean = () => false) {
  return navigator.locks.request(lock, async () => {
    const link = await findBinding(await bindings(), category)
    if (!link || (!link.pull && !link.pending.length)) return
    const url = (issue: Issue) => 'https://github.com/' + link.repo + '/issues/' + issue.number
    const { vault, cards } = await readProject(root, [category], category)
    const incoming = pull && link.pull ? await request<Result>(link.repo, link.cursor) : undefined
    for (const issue of incoming?.items ?? []) {
      if (issue.closed || issue.task || cards.some(card => card.issueUrl === url(issue))) continue
      const card = await saveNewWork(vault, {
        id: crypto.randomUUID(), title: issue.title, status: 'todo', startDate: localDay(new Date(issue.createdAt)),
        createdAt: issue.createdAt, updatedAt: issue.createdAt, source: null, body: '',
        projectPath: category.path, issueUrl: url(issue),
      })
      cards.push(card)
      changed(card)
    }
    if (incoming) {
      link.cursor = incoming.latest
      link.private = incoming.private
      await replace(category, link)
    }

    for (const item of [...link.pending]) {
      if (held(item.id)) continue
      const card = cards.find(c => c.id === item.id)
      if (link.push && card && !card.issueUrl && card.status === 'todo' && card.title !== '제목 없음') {
        const issue = await request<Issue>(link.repo, undefined, { ...item, title: card.title })
        const latest = (await readProject(root, [category], category)).cards.find(c => c.id === card.id)
        if (latest && !latest.issueUrl) changed(await writeCard(vault, { ...latest, issueUrl: url(issue) }))
      }
      link.pending = link.pending.filter(p => p.id !== item.id)
      await replace(category, link)
    }
    if (pull) link.checked = Date.now()
    await replace(category, link)
  })
}

export function listLinks(repo: string, list: 'issues' | 'pulls', signal: AbortSignal) {
  return request<{ items: Pick<Issue, 'number' | 'title' | 'closed'>[]; truncated?: boolean }>(
    repo, undefined, undefined, list, signal)
}

export function resolveIssue(category: Category, repo: string, card: Card, create: boolean) {
  return navigator.locks.request(lock, async () => {
    const link = await findBinding(await bindings(), category)
    if (!link || link.repo !== repo) throw new Error('저장소 연결을 다시 확인하세요.')
    const pending = link.pending.find(item => item.id === card.id)
    const issue = create ? await request<Issue>(repo, undefined, {
      id: card.id, title: card.title.trim(), since: pending?.since ?? card.createdAt
    }) : undefined
    if (pending) {
      link.pending = link.pending.filter(item => item !== pending)
      await replace(category, link)
    }
    return issue && 'https://github.com/' + repo + '/issues/' + issue.number
  })
}
