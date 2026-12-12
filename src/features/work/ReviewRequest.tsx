import { linkedPR, parsePullRequest } from '../../storage/reviews'
import { useEffect, useRef, useState } from 'react'
import { Copy, ExternalLink, GitPullRequest, X } from 'lucide-react'
import type { Binding } from '../../storage/issues'
import type { Card } from '../../storage/types'
import { reviewPrompt } from './reviewPrompt'

const chat = 'https://chatgpt.com/'
type Props = { card: Card; binding?: Binding; linkPR: (url: string) => void; close: () => void }

export function ReviewRequest({ card, binding, linkPR, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const manual = useRef<HTMLTextAreaElement>(null)
  const [address, setAddress] = useState(linkedPR(card.githubReviews) ?? '')
  const target = parsePullRequest(address)
  const [result, setResult] = useState<'idle' | 'copied' | 'manual'>('idle')
  const text = reviewPrompt(address, card.issueUrl, binding?.reviewPrompt)

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  async function copyAndOpen() {
    if (!text || !target) return
    linkPR(target.url)
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      setResult('manual')
      requestAnimationFrame(() => manual.current?.select())
      return
    }
    setResult('copied')
    window.open(chat, '_blank', 'noopener,noreferrer')
  }

  return <dialog className="review-dialog" ref={dialog} aria-labelledby="review-title" onCancel={close}>
    <header>
      <h2 id="review-title"><GitPullRequest size={18}/>리뷰 요청하기</h2>
      <button type="button" className="icon-button" aria-label="리뷰 요청 닫기" onClick={close}><X size={18}/></button>
    </header>
    <form onSubmit={event => { event.preventDefault(); void copyAndOpen() }}>
      <label>GitHub PR 주소
        <input type="url" autoFocus required autoComplete="off" spellCheck={false}
          placeholder={`https://github.com/${binding?.repo ?? 'owner/repo'}/pull/123`}
          value={address} onChange={event => { setAddress(event.target.value); setResult('idle') }}/>
      </label>
      {address.trim() && !text ? <p role="alert">GitHub의 Pull Request 주소를 입력하세요.</p>
        : <p role="status">{result === 'manual' ? '자동 복사가 차단됐어요. 아래 요청문을 직접 복사하세요.'
          : result === 'copied' ? '복사했어요. ChatGPT에 붙여넣고 전송하세요.'
          : '이 업무에 PR을 연결하고 GitHub에 게시된 리뷰와 댓글을 자동으로 저장합니다.'}</p>}
      {result === 'manual' && <textarea ref={manual} aria-label="리뷰 요청문" readOnly rows={6} value={text}/>}
      <footer>
        {result === 'idle' && <button type="button" className="button" disabled={!target}
          onClick={() => { if (target) { linkPR(target.url); close() } }}>PR만 연결</button>}
        {result !== 'idle' && <a className="button" href={chat} target="_blank" rel="noopener noreferrer">ChatGPT 열기 <ExternalLink size={14}/></a>}
        <button type="submit" className="button primary" disabled={!text}><Copy size={15}/>복사하고 ChatGPT 열기</button>
      </footer>
    </form>
  </dialog>
}
