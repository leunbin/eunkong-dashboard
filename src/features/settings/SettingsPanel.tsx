import { Folder } from 'lucide-react'

type Props = {
  folder: FileSystemDirectoryHandle | undefined
  connectionStatus: string
  supported: boolean
  working: boolean
  connect: (reuse: boolean) => Promise<void>
  disconnect: () => Promise<void>
  notice: { text: string; error?: boolean } | undefined
}

export function SettingsPanel({
  folder, connectionStatus, supported, working, connect, disconnect, notice,
}: Props) {
  return <>
    <div className="page-heading"><h1>설정</h1></div>
    <section className="settings-panel">
      <div className="settings-heading"><div className="folder-icon"><Folder size={22} /></div><div><h2>저장 폴더</h2><p>Mac의 문서(Documents)에 ProjectDesk 폴더를 만들고 선택하세요.</p></div></div>
      <dl><div><dt>폴더 이름</dt><dd>{folder?.name ?? '—'}</dd></div><div><dt>연결 상태</dt><dd>{connectionStatus}</dd></div></dl>
      <div className="settings-actions">
        {!folder && <button className="button primary" disabled={!supported || working} onClick={() => void connect(false)}>저장 폴더 연결</button>}
        <button className="button" disabled={!folder || working} onClick={() => void connect(true)}>다시 연결</button>
        <button className="button" disabled={!folder || !supported || working} onClick={() => void connect(false)}>다른 폴더 선택</button>
        <button className="button danger" disabled={!folder || working} onClick={() => void disconnect()}>연결 해제</button>
      </div>
    </section>
    {!supported && <p className="notice error" role="alert">폴더 연결을 지원하는 데스크톱 Chrome에서 열어 주세요.</p>}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={'notice' + (notice.error ? ' error' : '')}>{notice.text}</p>}
  </>
}
