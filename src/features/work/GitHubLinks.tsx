import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ExternalLink, Pencil, Plus, X } from 'lucide-react'
import { listLinks, type Binding } from '../../storage/issues'
import { linkedPR } from '../../storage/reviews'
import type { Card } from '../../storage/types'
import type { useIssues } from '../projects/useIssues'

export type IssuePicker = ReturnType<typeof useIssues>['issuePicker']
type Kind = 'issues' | 'pulls'
type Props = {
  card: Card; binding: Binding; connected: boolean; picker: IssuePicker; progress?: string
  linkIssue: (url?: string) => void; linkPR: (url?: string) => void
}
const names = { issues: '이슈', pulls: 'PR' }

export function GitHubLinks(props: Props) {
  const [kind, open] = useState<Kind>()
  const urls = { issues: props.card.issueUrl, pulls: linkedPR(props.card.githubReviews) }
  return <>
    {(['issues', 'pulls'] as const).map(key => {
      const url = urls[key]
      const label = names[key]
      return <div className="related-issue" key={key}>
        <span>관련 {label}</span>
        {url && <a href={url} target="_blank" rel="noopener noreferrer" title={url}>
          #{url.split('/').at(-1)} <ExternalLink size={13}/></a>}
        <button className="link-action" onClick={() => open(key)}
          aria-label={url ? '관련 ' + label + ' 변경' : label + ' 연결'}>
          {url ? <Pencil size={13}/> : <><Plus size={14}/>{label} 연결</>}
        </button>
        {key === 'issues' && !url && props.progress && <small role="status">{props.progress}</small>}
      </div>
    })}
    {kind && createPortal(<Picker {...props} kind={kind} url={urls[kind]} close={() => open(undefined)}/>, document.body)}
  </>
}

function Picker({ binding, card, picker, connected, kind, url, linkIssue, linkPR, close }: Props & {
  kind: Kind; url?: string; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, search] = useState('')
  const [result, setResult] = useState<Awaited<ReturnType<typeof listLinks>>>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const issue = kind === 'issues'
  const label = names[kind]
  const { repo } = binding
  const base = 'https://github.com/' + repo + (issue ? '/issues/' : '/pull/')
  const term = query.trim().toLowerCase()
  const pasted = term.startsWith(base) && term.slice(base.length).match(/^([1-9]\d*)(?:[/?#][^\s]*)?$/)
  const matches = result?.items.filter(item => item.title.toLowerCase().includes(term) || String(item.number) === term.replace(/^#/, ''))
  const { hold } = picker
  useEffect(() => {
    const el = dialog.current!
    if (issue) hold.current = card.id
    el.showModal()
    return () => {
      if (issue) hold.current = undefined
      el.close()
    }
  }, [issue, card.id, hold])

  useEffect(() => {
    if (!connected) return
    const controller = new AbortController()
    listLinks(repo, kind, controller.signal).then(setResult).catch(e => {
      if (!controller.signal.aborted) setNotice(e.message || '목록을 불러오지 못했습니다.')
    })
    return () => controller.abort()
  }, [repo, kind, connected])

  async function apply(next?: string, create = false) {
    setBusy(true)
    try {
      if (issue) linkIssue(await picker.resolve(repo, card, create) ?? next)
      else linkPR(next)
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : '연결하지 못했습니다.')
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="review-dialog link-dialog" aria-label={label + ' 연결'}
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <header><h2>{confirm ? '새 이슈 만들기' : label + ' 연결'}</h2>
      <button className="link-action" aria-label="닫기" disabled={busy} onClick={close}><X size={17}/></button>
    </header>
    {confirm ? <>
      <strong>{card.title}</strong>
      <p>{repo} · {binding.private ? '비공개' : '공개'} 저장소에 업무 제목으로 이슈를 만듭니다. 업무 본문은 보내지 않아요.
        이 업무에서 이미 만든 이슈가 있으면 다시 연결합니다.</p>
      <footer>
        <button className="button quiet" disabled={busy} onClick={() => setConfirm(false)}>취소</button>
        <button className="button primary" disabled={busy} onClick={() => apply(undefined, true)}>{busy ? '연결 중…' : '생성하고 연결'}</button>
      </footer>
    </> : <>
      <label>{repo}
        <input autoFocus aria-label={label + ' 검색 또는 URL'} placeholder="제목, #번호 또는 GitHub URL"
          value={query} onChange={e => search(e.target.value)} disabled={busy}
          onKeyDown={e => { if (e.key === 'Enter' && pasted) void apply(base + pasted[1]) }}/>
      </label>
      <div className="link-results">
        {pasted ? <button disabled={busy} onClick={() => apply(base + pasted[1])}>#{pasted[1]} 연결</button>
          : /^https?:/.test(term) ? <p role="alert">{repo}의 {label} 주소를 입력하세요.</p>
          : !connected ? <p>GitHub에 로그인하면 검색할 수 있어요. URL로 바로 연결할 수도 있어요.</p>
          : notice ? <p>{notice} URL을 직접 입력해도 돼요.</p>
          : !matches ? <p role="status">목록 불러오는 중…</p>
          : !matches.length ? <p>일치하는 {label}가 없어요.</p>
          : matches.map(item => <button key={item.number} disabled={busy} onClick={() => apply(base + item.number)}>
            <small>#{item.number}</small><span>{item.title}</span><small>{item.closed ? '닫힘' : '열림'}</small>
          </button>)}
      </div>
      {result?.truncated && <p>최근 변경된 항목만 표시됩니다. 이전 항목은 URL로 연결하세요.</p>}
      {url && issue && <p>연결을 해제해도 GitHub 원본은 유지됩니다.</p>}
      {!issue && !!card.githubReviews?.length && <p>다른 PR을 연결하면 이 업무에서 이전 PR의 리뷰와 댓글이 삭제됩니다. 직접 쓴 메모와 GitHub 원본은 유지됩니다. 연결만 해제하면 리뷰도 남습니다.</p>}
      <footer>
        {url && <button className="button quiet danger" disabled={busy} onClick={() => apply()}>연결 해제</button>}
        {issue ? <button className="button quiet" disabled={busy || !connected || !card.title.trim() || card.title.trim() === '제목 없음'}
          onClick={() => setConfirm(true)}><Plus size={14}/>새 이슈 만들기</button>
          : <a className="button quiet" href={'https://github.com/' + repo + '/compare'} target="_blank" rel="noopener noreferrer">GitHub에서 PR 만들기 <ExternalLink size={13}/></a>}
      </footer>
    </>}
    {error && <p role="alert">{error}</p>}
  </dialog>
}
