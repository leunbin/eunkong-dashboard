import { ReviewHistory } from './ReviewHistory'
import { ReviewRequest } from './ReviewRequest'
import type { Binding } from '../../storage/issues'
import { lazy, Suspense, useState, type Dispatch, type SetStateAction } from 'react'
import { ArrowLeft, CodeXml, ExternalLink } from 'lucide-react'
import { statuses, statusLabels, type Status, type Vault } from '../../storage/types'
import type { Draft } from './useWorkDraft'

const DocumentBody = lazy(() => import('../editor/DocumentBody').then(module => ({ default: module.DocumentBody })))

type Props = {
  connected: boolean
  binding?: Binding
  issueProgress?: string
  projectPath?: string[]
  draft: Draft
  vault: Vault
  saving: boolean
  deleting: boolean
  editorBusy: boolean
  closeDraft: () => void
  projectMode: 'board' | 'list'
  saveError: string
  dirty: boolean
  saved: boolean
  save: () => Promise<void>
  removeWork: () => Promise<void>
  deleteError: string
  setDraft: Dispatch<SetStateAction<Draft | undefined>>
  relativeRoot: string
  setEditorBusy: (busy: boolean) => void
}

export function WorkDocument({
  connected, binding, issueProgress, projectPath, draft, vault, saving, deleting, editorBusy, closeDraft, projectMode, saveError, dirty,
  saved, save, removeWork, deleteError, setDraft, relativeRoot, setEditorBusy,
}: Props) {
  const [reviewOpen, setReviewOpen] = useState(false)
  const canReview = !!(binding || draft.card.issueUrl || draft.card.githubReviews?.length)
  return <section className="work-document" aria-label="업무 상세">
    <header className="document-toolbar">
      <button className="button quiet" disabled={saving || deleting || editorBusy} onClick={() => closeDraft()}>
        <ArrowLeft size={16} /> {projectMode === 'list' ? '업무 목록' : '보드'}
      </button>
      <div className="document-save">
        <span role="status" className={saveError ? 'save-error' : ''}>
          {deleting ? '삭제 중…' : saving ? '저장 중…' : saveError ? '저장 실패' : dirty ? '저장 대기 중' : saved ? '저장 완료' : draft.card.source ? '저장됨' : '자동 저장'}
        </span>
        {saveError && <button className="button small" disabled={saving || deleting || editorBusy} onClick={() => void save()}>다시 저장</button>}
        {draft.card.source !== null && <button className="button quiet small danger" disabled={saving || deleting || editorBusy}
          onClick={() => void removeWork()}>문서 삭제</button>}
      </div>
    </header>
    <article className="workspace document-page" inert={deleting}>
      {saveError && <p className="notice error" role="alert">{saveError}</p>}
      {deleteError && <p className="notice error" role="alert">{deleteError}</p>}
      <input id="work-title" className="document-title" aria-label="업무 제목" value={draft.card.title} placeholder="제목 없음"
        onChange={event => {
          const title = event.target.value
          setDraft(current => current && { ...current, card: { ...current.card, title } })
        }} />
      <div className="task-project"><span>프로젝트</span><strong>{projectPath?.join(' / ') || '미지정'}</strong></div>
      <div className="task-properties">
      <label className="document-status"><span>상태</span>
        <span className={'work-status ' + draft.card.status}><span className="status-dot" aria-hidden="true" />
          <select aria-label="상태" value={draft.card.status} onChange={event => {
            const status = event.target.value as Status
            setDraft(current => current && { ...current, card: { ...current.card, status } })
          }}>
            {statuses.map(status => <option key={status} value={status}>{statusLabels[status]}</option>)}
          </select>
        </span>
      </label>
      <label>시작일<input type="date" required max={draft.card.dueDate} value={draft.card.startDate}
        onChange={event => {
          const startDate = event.target.value
          if (event.target.validity.valid && startDate) setDraft(current => current && { ...current, card: { ...current.card, startDate } })
        }} /></label>
      <label>마감일<input type="date" min={draft.card.startDate} value={draft.card.dueDate ?? ''}
        onChange={event => {
          const dueDate = event.target.value || undefined
          if (event.target.validity.valid) setDraft(current => current && { ...current, card: { ...current.card, dueDate } })
        }} /></label>
      {!draft.card.issueUrl && issueProgress && <div className="related-issue" role="status"><span>관련 이슈</span>{issueProgress}</div>}
      {draft.card.issueUrl && <div className="related-issue"><span>관련 이슈</span>
        <a href={draft.card.issueUrl} target="_blank" rel="noopener noreferrer">
          {draft.card.issueUrl.replace('https://github.com/', '').replace('/issues/', ' #')} <ExternalLink size={13}/>
        </a>
      </div>}
      {canReview && <button type="button" className="button review-start" onClick={() => setReviewOpen(true)}>
        <CodeXml size={15}/>리뷰 요청하기
      </button>}
      </div>
      {reviewOpen && <ReviewRequest card={draft.card} binding={binding} close={() => setReviewOpen(false)}
        linkPR={url => setDraft(current => {
          if (!current || current.card.id !== draft.card.id) return current
          const threads = current.card.githubReviews ?? []
          if (threads[0]?.url === url) return current
          const selected = threads.find(item => item.url === url) ?? { url, entries: [] }
          const githubReviews = [selected, ...threads.filter(item => item.url !== url)]
          return { ...current, card: { ...current.card, githubReviews } }
        })}/>}
      <Suspense fallback={<p role="status">편집기 불러오는 중…</p>}>
        <DocumentBody key={draft.card.id} vault={vault} value={draft.text} relativeRoot={relativeRoot}
          onChange={text => setDraft(current => current ? { ...current, text } : current)} onBusy={setEditorBusy} />
      </Suspense>
      {(canReview || draft.card.reviewNotes) && <ReviewHistory draft={draft} connected={connected} setDraft={setDraft}/>}
    </article>
  </section>
}
