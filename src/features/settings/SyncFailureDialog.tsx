import { useEffect, useRef } from 'react'
import { CloudAlert, RefreshCw } from 'lucide-react'

type Props = {
  error: string
  connected: boolean
  busy: boolean
  dismiss: () => void
  retry?: () => void
  review: () => void
}

export function SyncFailureDialog({ error, connected, busy, dismiss, retry, review }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  return <dialog ref={dialog} className="sync-failure" onCancel={dismiss}
    aria-labelledby="sync-failure-title" aria-describedby="sync-failure-message">
    <h2 id="sync-failure-title"><CloudAlert size={20}/>GitHub 동기화 실패</h2>
    <p id="sync-failure-message">{error}</p>
    <div>
      <button type="button" className="button quiet" onClick={dismiss}>나중에</button>
      <button type="button" className={retry ? 'button' : 'button primary'} disabled={busy} onClick={review}>
        {connected ? '변경 사항 확인' : '로그인 설정'}
      </button>
      {retry && <button type="button" className="button primary" disabled={busy} onClick={retry}>
        <RefreshCw size={14}/>다시 동기화
      </button>}
    </div>
  </dialog>
}
