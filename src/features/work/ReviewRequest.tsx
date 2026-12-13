import { linkedPR, parsePullRequest } from '../../storage/reviews'
import { useEffect, useRef, useState } from 'react'
import { Copy, ExternalLink, GitPullRequest, X } from 'lucide-react'
import type { Binding } from '../../storage/issues'
import type { Card } from '../../storage/types'
import { reviewPrompt } from './reviewPrompt'

import { chatAddress } from '../reviewExtension/chat'

const feedback = {
  idle: '이 업무에 PR을 연결하고 GitHub에 게시된 리뷰와 댓글을 자동으로 저장합니다.',
  manual: '자동 복사가 차단됐어요. 아래 요청문을 직접 복사하세요.',
  copied: '복사했어요. ChatGPT에 붙여넣고 전송하세요.',
  missing: '확장 프로그램이 연결되지 않았어요. 프로젝트 설정에서 설치 후 새로고침하거나 아래 복사 버튼을 사용하세요.',
  sending: '지정한 ChatGPT 대화로 전송 중입니다. 창을 닫아도 전송은 취소되지 않아요.',
  sent: 'ChatGPT 대화에 요청문이 표시됐어요. GitHub 리뷰 작성 여부는 별도로 확인하세요.',
  blocked: '자동 전송을 중단했어요. 로그인 상태, 대화 주소와 작성 중인 내용을 확인하세요.',
  connection: '대화 탭에 확장이 연결되지 않았어요. 확장 버전과 chatgpt.com 사이트 접근 권한을 확인하세요.',
  redirect: '열린 대화가 설정된 주소와 달라 전송을 중단했어요. 대화 주소를 다시 확인하세요.',
  composer: 'ChatGPT 입력창을 찾지 못했어요. 로그인과 대화의 입력 가능 여부를 확인하세요.',
  history: '입력창은 찾았지만 기존 메시지를 확인하지 못해 전송을 중단했어요.',
  focus: 'ChatGPT 입력창을 활성화하지 못했어요. 열린 창이나 팝업을 확인하세요.',
  draft: '작성 중인 내용이나 진행 중인 응답이 있어 전송하지 않았어요.',
  input: '입력창의 내용이 요청문과 일치하는지 확인할 수 없어 전송하지 않았어요.',
  button: '전송 버튼이 비활성화돼 있어 요청문을 입력한 상태로 두었어요.',
  missingButton: '전송 버튼을 찾지 못했고 입력창에서 포커스가 벗어났어요. 대화에서 요청문을 확인하세요.',
  unknown: '전송 여부를 확인하지 못했어요. 중복 전송을 피하려면 먼저 대화를 확인하세요.',
}

type Props = { card: Card; binding?: Binding; linkPR: (url: string) => void; close: () => void }

export function ReviewRequest({ card, binding, linkPR, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const manual = useRef<HTMLTextAreaElement>(null)
  const [address, setAddress] = useState(linkedPR(card.githubReviews) ?? '')
  const target = parsePullRequest(address)
  const [result, setResult] = useState<keyof typeof feedback>('idle')
  const chat = chatAddress(binding?.reviewChat)
  const [requestId, setRequestId] = useState('')
  const pending = result === 'sending'
  useEffect(() => {
    if (!pending) return
    function receive(event: MessageEvent) {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'projectdesk-review' ||
          event.data.id !== requestId) return
      const status = event.data.status
      setResult(['sent', 'blocked', 'connection', 'redirect', 'composer', 'history', 'focus', 'draft', 'input', 'button', 'missingButton'].includes(status) ? status : 'unknown')
    }
    window.addEventListener('message', receive)
    const timer = window.setTimeout(() => setResult('unknown'), 50000)
    return () => {
      window.removeEventListener('message', receive)
      window.clearTimeout(timer)
    }
  }, [pending, requestId])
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
    window.open(chat || 'https://chatgpt.com/', '_blank', 'noopener,noreferrer')
  }

  return <dialog className="review-dialog" ref={dialog} aria-labelledby="review-title" onCancel={close}>
    <header>
      <h2 id="review-title"><GitPullRequest size={18}/>리뷰 요청하기</h2>
      <button type="button" className="icon-button" aria-label="리뷰 요청 닫기" onClick={close}><X size={18}/></button>
    </header>
    <form onSubmit={event => { event.preventDefault(); if (!chat) void copyAndOpen() }}>
      <label>GitHub PR 주소
        <input type="url" disabled={pending} autoFocus required autoComplete="off" spellCheck={false}
          placeholder={`https://github.com/${binding?.repo ?? 'owner/repo'}/pull/123`}
          value={address} onChange={event => { setAddress(event.target.value); setResult('idle') }}/>
      </label>
      {address.trim() && !text ? <p role="alert">GitHub의 Pull Request 주소를 입력하세요.</p>
        : <p role="status">{feedback[result]}</p>}
      {chat && <p>전송할 대화 · <a href={chat} target="_blank" rel="noopener noreferrer">{chat}</a></p>}
      {text && chat && <details><summary>전송할 요청문 확인</summary><textarea rows={6} readOnly value={text}/></details>}
      {result === 'manual' && <textarea ref={manual} aria-label="리뷰 요청문" readOnly rows={6} value={text}/>}
      <footer>
        {result === 'idle' && <button type="button" className="button" disabled={!target}
          onClick={() => { if (target) { linkPR(target.url); close() } }}>PR만 연결</button>}
        {!chat && result !== 'idle' && <a className="button" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">ChatGPT 열기 <ExternalLink size={14}/></a>}
        {!pending && result !== 'sent' && <button type={chat ? 'button' : 'submit'} className={chat ? 'button' : 'button primary'}
          onClick={chat ? () => void copyAndOpen() : undefined} disabled={!text}><Copy size={15}/>복사하고 ChatGPT 열기</button>}
        {chat && result === 'idle' && <button type="button" className="button primary" disabled={!target}
          data-review-send={chat} data-prompt={text} onClick={event => {
            if (!target) return
            const id = event.currentTarget.dataset.requestId
            if (!id) return setResult('missing')
            linkPR(target.url)
            setRequestId(id)
            setResult('sending')
          }}>ChatGPT로 전송</button>}
        {result === 'sent' && <button type="button" className="button primary" onClick={close}>완료</button>}
      </footer>
    </form>
  </dialog>
}
