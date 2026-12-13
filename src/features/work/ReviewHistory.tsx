import MarkdownIt from 'markdown-it'
import { memo, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { ExternalLink, MessageCircleHeart, RefreshCw } from 'lucide-react'
import { linkedPR, loadReviews, type ReviewThread } from '../../storage/reviews'
import type { Draft } from './useWorkDraft'

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true })
markdown.disable('image')
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  tokens[index].attrSet('target', '_blank')
  tokens[index].attrSet('rel', 'noopener noreferrer')
  return renderer.renderToken(tokens, index, options)
}

const ReviewBody = memo(function ReviewBody({ body }: { body: string }) {
  return <div className="review-body" dangerouslySetInnerHTML={{ __html: markdown.render(body) }}/>
})

type Props = {
  draft: Draft
  connected: boolean
  setDraft: Dispatch<SetStateAction<Draft | undefined>>
}

function Thread({ thread }: { thread: ReviewThread }) {
  return <section className="review-thread">
    <a href={thread.url} target="_blank" rel="noopener noreferrer">
      {thread.url.replace('https://github.com/', '').replace('/pull/', ' #')} <ExternalLink size={13}/>
    </a>
    {thread.entries.map(entry => {
      const anchor = entry.id.replace('discussion_r-', 'discussion_r')
      const kind = entry.id.startsWith('pullrequestreview-') ? '리뷰' : entry.path ? '코드 댓글' : '대화'
      return <article key={entry.id}>
        <header>
          <strong>@{entry.author}</strong><span><MessageCircleHeart size={14} aria-hidden="true"/>{kind}</span>
          <a href={thread.url + '#' + anchor} target="_blank" rel="noopener noreferrer">
            <time dateTime={entry.time}>{new Date(entry.time).toLocaleString('ko-KR', {
              dateStyle: 'medium', timeStyle: 'short'
            })}</time> <ExternalLink size={12}/>
          </a>
        </header>
        {entry.path && <code>{entry.path}{entry.line ? ':' + entry.line : ''}</code>}
        <ReviewBody body={entry.body}/>
      </article>
    })}
  </section>
}

export function ReviewHistory({ draft, connected, setDraft }: Props) {
  const threads = draft.card.githubReviews ?? []
  const url = linkedPR(threads)
  const id = draft.card.id
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [checked, setChecked] = useState('')
  const refresh = useRef<() => void>(() => {})

  useEffect(() => {
    setError('')
    setChecked('')
    setLoading(false)
    if (!url || !connected) return
    const controller = new AbortController()
    let running = false
    async function update() {
      if (running || !url || controller.signal.aborted) return
      running = true
      setLoading(true)
      setError('')
      try {
        const entries = await loadReviews(url, controller.signal)
        if (controller.signal.aborted) return
        setDraft(current => {
          const previous = current?.card.githubReviews
          if (!current || current.card.id !== id || !previous || linkedPR(previous) !== url) return current
          if (JSON.stringify(previous[0].entries) === JSON.stringify(entries)) return current
          return { ...current, card: { ...current.card, githubReviews: [{ url, entries }, ...previous.slice(1)] } }
        })
        setChecked(new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }))
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'GitHub 연결을 확인하세요.')
      } finally {
        running = false
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    refresh.current = update
    const visible = () => { if (!document.hidden) void update() }
    visible()
    const timer = window.setInterval(visible, 120000)
    document.addEventListener('visibilitychange', visible)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
      refresh.current = () => {}
    }
  }, [id, url, connected, setDraft])

  const count = threads.reduce((sum, item) => sum + item.entries.length, 0)
  return <details className="review-notes">
    <summary>리뷰 기록{count ? ' · ' + count + '건' : ''}</summary>
    {url && <>
      <div className="review-tools">
        <span role="status">{!connected ? 'GitHub 로그인 후 갱신할 수 있어요.' : loading ? '리뷰 확인 중…'
          : checked ? '최근 확인 ' + checked : ''}</span>
        <button type="button" className="button small" disabled={!connected || loading} onClick={() => refresh.current()}>
          <RefreshCw size={14}/>리뷰 새로고침
        </button>
      </div>
      {error && <p role="alert" className="notice error">{error}</p>}
      {!loading && !error && connected && !threads[0].entries.length &&
        <p className="review-empty">아직 이 PR에 등록된 리뷰가 없어요.</p>}
    </>}
    {threads.map(thread => <Thread key={thread.url} thread={thread}/>)}
    <textarea aria-label="리뷰 기록" placeholder="리뷰 메모를 남겨 보세요."
      rows={3} value={draft.card.reviewNotes ?? ''} onChange={event => {
        const reviewNotes = event.target.value
        setDraft(current => current && { ...current, card: { ...current.card, reviewNotes } })
      }}/>
  </details>
}
