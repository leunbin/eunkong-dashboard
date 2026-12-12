import { useEffect, useState } from 'react'
import { github } from '../../storage/github'
import { SyncReviewRequired, backup, historyFor, preview, setAutomatic, synchronize, type Plan } from '../../storage/sync'

type Root = FileSystemDirectoryHandle
const failure = (error: unknown) => error instanceof Error && !(error instanceof TypeError)
  ? error.message : '연결을 확인하고 다시 시도하세요. 로컬 변경 내용은 유지됩니다.'

export function useSync(root: Root | undefined, refresh: (root: Root) => Promise<void>, setWorking: (busy: boolean) => void) {
  const [session, setSession] = useState<Awaited<ReturnType<typeof github.session>>>({ enabled: false, connected: false })
  const [history, setHistory] = useState<Awaited<ReturnType<typeof historyFor>>>()
  const [plan, setPlan] = useState<Plan>()
  const [prompt, setPrompt] = useState<'upload' | 'review'>()
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [activity, setActivity] = useState('')
  const [revision, setRevision] = useState(0)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    const url = new URL(location.href)
    const signedIn = url.searchParams.get('login') === 'success'
    github.session().then(async current => {
      setSession(current)
      if (current.connected && signedIn) {
        await github.index()
        setMessage('비공개 저장소에 연결했습니다.')
      }
    }).catch(e => setError(failure(e)))
    if (url.searchParams.get('login') === 'failed') setError('GitHub 로그인에 실패했습니다. 저장소 소유자 계정인지 확인하세요.')
    if (url.searchParams.has('login')) {
      url.searchParams.delete('login')
      window.history.replaceState(null, '', url)
    }
  }, [])

  useEffect(() => {
    let stale = false
    setPrompt(undefined)
    setHistory(undefined)
    setPending(false)
    setPlan(undefined)
    setMessage('')
    if (root) void historyFor(root).then(saved => {
      if (!stale) {
        setHistory(saved)
        if (saved?.auto) setPending(true)
      }
    }).catch(e => setError(failure(e)))
    return () => { stale = true }
  }, [root])

  function changed() {
    setRevision(n => n + 1)
    setPending(true)
    setMessage('')
    setPlan(undefined)
  }

  useEffect(() => {
    if (!root || !session.connected || !history?.auto || !pending || activity || error || plan) return
    const timer = window.setTimeout(async () => {
      setActivity('GitHub에 저장 중…')
      setPending(false)
      try {
        const saved = await synchronize(root)
        setHistory(saved)
      } catch (e) {
        setError(failure(e))
        setPrompt(e instanceof SyncReviewRequired ? 'review' : 'upload')
        github.session().then(setSession).catch(() => {})
        setPending(true)
      } finally {
        setActivity('')
      }
    }, 1800)
    return () => clearTimeout(timer)
  }, [revision, root, session.connected, history, pending, activity, error, plan])

  async function run(label: string, action: () => Promise<void>, promptOnFailure = false) {
    if (activity) return
    setActivity(label)
    setWorking(true)
    setError('')
    setMessage('')
    try { await action() } catch (e) {
      setError(failure(e))
      if (promptOnFailure) setPrompt('review')
      setPlan(undefined)
      github.session().then(setSession).catch(() => {})
    } finally {
      setActivity('')
      setWorking(false)
    }
  }

  function logout() {
    return run('로그아웃 중…', async () => {
      await github.logout()
      setSession({ ...session, connected: false })
      setPlan(undefined)
    })
  }

  function inspect() {
    if (root) return run('변경 사항 비교 중…', async () => {
      const result = await preview(root)
      setPlan(result)
      setPending(!!(result.uploads.length || result.downloads.length || result.conflicts.length))
    }, true)
  }

  function apply() {
    if (!root || !plan) return
    const deletes = [...plan.uploads, ...plan.downloads].filter(c => c.sha === null).length
    if (deletes && !confirm('동기화에 삭제 ' + deletes + '건이 포함됩니다. 변경 목록대로 적용할까요?')) return
    return run('동기화 중…', async () => {
      const saved = await synchronize(root, plan)
      setHistory(saved)
      setPlan(undefined)
      setPending(false)
      if (plan.downloads.length) await refresh(root)
      setMessage('동기화 완료 · 업로드 ' + plan.uploads.length + '건 · 다운로드 ' + plan.downloads.length + '건')
    }, true)
  }

  function toggle(auto: boolean) {
    if (root && history) return run('설정 저장 중…', async () => {
      setHistory({ ...history, auto })
      try { await setAutomatic(root, auto) }
      catch (e) { setHistory(history); throw e }
      if (auto) changed()
    })
  }

  function exportData() {
    if (root) return run('백업 중…', async () => {
      try { setMessage('백업 완료 · ' + await backup(root)) }
      catch (e) { if (!(e instanceof DOMException && e.name === 'AbortError')) throw e }
    })
  }

  function dismissPrompt() {
    setPrompt(undefined)
  }

  function retryUpload() {
    dismissPrompt()
    setError('')
    setPending(true)
  }

  const status = activity || (error || plan?.conflicts.length ? '동기화 확인 필요' : !session.connected ? '' :
    !history ? 'GitHub · 설정 필요' : pending ? 'GitHub · 동기화 대기' : 'GitHub · 연결됨')
  return { prompt, dismissPrompt, retryUpload, session, history, plan, error, activity, message, logout, inspect, apply, toggle, changed, status, exportData }
}
