import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { bindings, configure, enqueue, findBinding, rebind, resolveIssue, syncIssues, type Binding } from '../../storage/issues'
import type { Card, Category, Vault } from '../../storage/types'
import { findProject, projectFolders } from './readProject'

type Options = Parameters<typeof configure>[1]
type Props = {
  root?: Vault; categories: Category[]; active?: Category; connected: boolean
  onCard: (category: Category, card: Card) => void
}
const message = (e: unknown) => e instanceof Error && !(e instanceof TypeError) ? e.message : 'GitHub 연결을 확인해 주세요.'

export function useIssues(props: Props) {
  const hold = useRef<string | undefined>(undefined)
  const latest = useRef(props)
  useLayoutEffect(() => { latest.current = props })
  const [link, setLink] = useState<Binding>()
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const timers = useRef(new Map<Category, number>())
  const { root, active, connected } = props

  function report(category: Category, error: string) {
    setErrors(previous => ({ ...previous, [category.path.join('/')]: error }))
  }

  async function reload(category: Category) {
    const found = await findBinding(await bindings(), category)
    if (latest.current.active === category) setLink(found)
  }

  useEffect(() => {
    setLink(undefined)
    if (active) void reload(active).catch(e => report(active, message(e)))
  }, [active])

  async function run(category: Category, pull: boolean) {
    const { root, connected } = latest.current
    if (!root || !connected) return
    try {
      await syncIssues(root, category, pull, card => {
        if (latest.current.root === root) latest.current.onCard(category, card)
      }, id => hold.current === id)
      report(category, '')
      await reload(category)
    } catch (e) {
      report(category, message(e))
      await reload(category).catch(() => {})
    }
  }

  useEffect(() => {
    if (!root || !connected) return
    let stopped = false
    let running = false
    async function check() {
      if (running || document.hidden) return
      running = true
      try {
        const all = await bindings()
        if (!all.length) return
        for (const category of projectFolders(latest.current.categories)) {
          if (stopped) return
          if (await findBinding(all, category)) await run(category, true)
        }
      } catch (e) {
        if (latest.current.active) report(latest.current.active, message(e))
      } finally { running = false }
    }
    void check()
    const timer = window.setInterval(check, 300000)
    document.addEventListener('visibilitychange', check)
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      timers.current.forEach(t => clearTimeout(t))
      timers.current.clear()
    }
  }, [root, connected])

  async function save(options?: Options) {
    if (!active) return
    setBusy(true)
    try {
      await configure(active, options)
      report(active, '')
      await reload(active)
      if (options) await run(active, true)
      return true
    } catch (e) { report(active, message(e)); return false }
    finally { setBusy(false) }
  }

  function saved(card: Card, before?: Card) {
    if (!active || card.status !== 'todo' || card.issueUrl || card.title === '제목 없음') return
    const category = active
    const pending = timers.current
    const entered = before?.status !== 'todo' || before.title === '제목 없음'
    if (!entered && !pending.has(category)) return
    if (entered) void enqueue(category, card).then(() => reload(category)).catch(e => report(category, message(e)))
    clearTimeout(pending.get(category))
    pending.set(category, window.setTimeout(function flush() {
      if (hold.current && latest.current.active === category) {
        pending.set(category, window.setTimeout(flush, 2200))
        return
      }
      pending.delete(category)
      if (latest.current.root === root) void run(category, false)
    }, 2200))
  }

  async function relocate(category: Category, path?: string[], tree?: Category[]) {
    const changes = [...projectFolders([category])].map(before => ({
      before, after: tree && path ? findProject(tree, [...path, ...before.path.slice(category.path.length)]) : undefined
    }))
    try { await rebind(changes) }
    catch { report(category, '이슈 연결을 갱신하지 못했습니다. 저장소를 다시 연결하세요.') }
  }

  async function checkNow() {
    if (!active) return
    setBusy(true)
    try { await run(active, true) } finally { setBusy(false) }
  }

  async function resolve(repo: string, card: Card, create: boolean) {
    if (!active) throw new Error('프로젝트를 다시 열어 주세요.')
    const url = await resolveIssue(active, repo, card, create)
    await reload(active)
    return url
  }

  return { issuePicker: { hold, resolve }, link, busy, error: active ? errors[active.path.join('/')] : '', connected, save, checkNow, saved, relocate }
}
