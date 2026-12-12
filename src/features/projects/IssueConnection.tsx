import { useState } from 'react'
import { GitFork, RefreshCw } from 'lucide-react'
import type { useIssues } from './useIssues'

type Props = { project: string; issues: ReturnType<typeof useIssues>; settings: () => void }

export function IssueConnection({ project, issues, settings }: Props) {
  const { link, busy, error, connected } = issues
  const [repo, setRepo] = useState(link?.repo ?? (project.replace(/\s/g, '') === '코딩테스트' ? 'leunbin/daily-coding-test' : ''))
  const [pull, setPull] = useState(link?.pull ?? true)
  const [push, setPush] = useState(link?.push ?? false)
  const [reviewPrompt, setReviewPrompt] = useState(link?.reviewPrompt ?? '')
  const [include, setInclude] = useState(false)
  return <section className="issue-connection">
    <h3><GitFork size={16}/> GitHub 저장소 연결</h3>
    {link && connected && <button type="button" className="button quiet" disabled={busy} onClick={() => void issues.checkNow()}>
      <RefreshCw size={14}/>{busy ? '확인 중…' : '지금 확인'}</button>}
    {link && <small>{link.private ? '비공개' : '공개'} · {link.push && link.pull ? '양방향' : link.pull ? '가져오기' : link.push ? '이슈 생성' : '수동 연결'} · {!connected ? '로그인 필요' : link.pending.length ? '이슈 생성 대기 ' + link.pending.length + '건'
      : link.checked ? '최근 확인 ' + new Date(link.checked).toLocaleString('ko-KR') : ''}</small>}
    {error && <p className="notice error" role="alert">{error}</p>}
    <form onSubmit={async event => {
      event.preventDefault()
      if (await issues.save({ repo, pull, push, include, reviewPrompt })) setInclude(false)
    }}>
      {!connected ? <><p>GitHub 로그인 후 이 프로젝트에 저장소를 연결할 수 있어요.</p>
        <button type="button" className="button" onClick={settings}>설정으로 이동</button></> : <>
        <label>저장소 주소<input required aria-label="GitHub 저장소" value={repo} disabled={busy}
          placeholder="소유자/저장소 또는 GitHub 주소" onChange={e => { setRepo(e.target.value); setPush(false) }}/></label>
        <label><input type="checkbox" checked={pull} onChange={e => { setPull(e.target.checked); setInclude(false) }}/>새 이슈를 할 일로 가져오기</label>
        {pull && <label className="issue-existing"><input type="checkbox" checked={include} onChange={e => setInclude(e.target.checked)}/>기존 열린 이슈도 가져오기</label>}
        <label><input type="checkbox" checked={push} onChange={e => setPush(e.target.checked)}/>할 일에 추가하거나 옮기면 이슈 만들기</label>
        <p>{push && '공개 저장소에서는 업무 제목이 공개됩니다. 본문과 첨부는 보내지 않아요. '}
          {pull && '앱을 열 때와 사용 중 5분마다 새 이슈를 확인합니다.'}
          {!pull && !push && '업무 상세에서 이슈와 PR을 직접 연결할 수 있어요.'}</p>
        <details className="review-template">
          <summary>코드 리뷰 요청문</summary>
          <textarea aria-label="프로젝트 리뷰 요청문" rows={4} value={reviewPrompt}
            placeholder="비워 두면 기본 리뷰 기준을 사용합니다." onChange={e => setReviewPrompt(e.target.value)} />
        </details>
        <div><button className="button primary" disabled={busy || !repo.trim()}>
          {busy ? '연결 중…' : link ? '연결 설정 저장' : '저장소 연결'}</button>
        {link && <button type="button" className="button danger" disabled={busy} onClick={async () => {
          if (await issues.save()) { setPush(false); setPull(true); setInclude(false) }
        }}>연결 해제</button>}</div>
      </>}
    </form>
  </section>
}
