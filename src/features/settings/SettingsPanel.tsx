import { ArrowDown, ArrowUp, Database, Download, Folder, Cloud, RefreshCw, ShieldCheck } from 'lucide-react'
import type { useSync } from './useSync'

type Props = {
  folder?: FileSystemDirectoryHandle
  root?: FileSystemDirectoryHandle
  sync: ReturnType<typeof useSync>
  connectionStatus: string
  supported: boolean
  working: boolean
  connect: (reuse: boolean, browser?: boolean) => Promise<void>
  disconnect: () => Promise<void>
  notice: { text: string; error?: boolean } | undefined
}

export function SettingsPanel({ folder, root, sync, connectionStatus, supported, working, connect, disconnect, notice }: Props) {
  const { session, history, plan, activity, error, message } = sync
  const changes = plan && [...plan.uploads.map(c => ({ ...c, target: 'GitHub' })),
    ...plan.downloads.map(c => ({ ...c, target: '로컬' }))]
  return <div className="preferences">
    <div className="page-heading"><h1>설정</h1></div>
    {notice && <p role={notice.error ? 'alert' : 'status'} className={'notice' + (notice.error ? ' error' : '')}>{notice.text}</p>}
    <section className="settings-panel">
      <div className="settings-heading">
        <div className="folder-icon"><Cloud size={21}/></div>
        <div><h2>GitHub 동기화</h2><p>leunbin/eunkong-dashboard-docs · main</p></div>
        <span className={'sync-badge' + (session.connected ? ' connected' : '')}>{session.connected ? '로그인됨' : '연결 전'}</span>
      </div>
      {session.configured === false && <p className="sync-feedback">
        {session.enabled ? '서버의 저장소 연결 설정을 확인하세요.' : '서버에 GitHub 로그인이 설정되지 않았습니다.'}
      </p>}
      {!session.connected ? <>
        {session.enabled && <a className="button primary" href="/api/auth?action=github">GitHub로 로그인</a>}
      </> : <>
        <div className="sync-row">
          <div><h3>마지막 동기화</h3><p>{history ? new Date(history.time).toLocaleString('ko-KR') : '아직 동기화한 기록이 없습니다.'}</p></div>
          <button className="button quiet" disabled={working} onClick={() => void sync.logout()}>로그아웃</button>
        </div>
        <label className="sync-row">
          <div><h3>저장 후 자동 업로드</h3><p>첫 동기화 후 켤 수 있어요. 삭제도 반영하며, 원격 변경이 있으면 멈춥니다.</p></div>
          <input type="checkbox" role="switch" aria-label="저장 후 자동 업로드" disabled={working || !history}
            checked={!!history?.auto} onChange={event => void sync.toggle(event.target.checked)} />
        </label>
        {root ? <>
          <div className="sync-row">
            <div><h3>{history ? '변경 사항 확인' : '기존 데이터 마이그레이션'}</h3>
              <p>로컬과 GitHub를 비교합니다. 적용 전까지 파일은 바뀌지 않아요.</p></div>
            <button className="button" disabled={working} onClick={() => void sync.inspect()}><RefreshCw size={14}/>변경 사항 확인</button>
          </div>
          {plan && <div className="sync-preview">
            <div className="sync-totals"><span><ArrowUp size={14}/>업로드 {plan.uploads.length}</span>
              <span><ArrowDown size={14}/>다운로드 {plan.downloads.length}</span>
              <span>충돌 {plan.conflicts.length}</span></div>
            {!!plan.conflicts.length && <div role="alert">양쪽에서 변경된 파일입니다. 백업 후 한쪽의 내용을 맞추고 다시 비교하세요.
              {plan.conflicts.map(path => <p key={path}>{path}</p>)}</div>}
            {!!changes?.length && <details open={changes.length <= 6}><summary>변경 목록 {changes.length}건</summary>
              <ul>{changes.map(c => <li key={c.path}><b>{c.target} {c.sha ? '저장' : '삭제'}</b>
                {c.path.replace(/\/\.gitkeep$/, ' (폴더)')}</li>)}</ul></details>}
            {!changes?.length && !plan.conflicts.length && <p>로컬과 GitHub의 내용이 같습니다.</p>}
            {(plan.first || !!changes?.length) && <button className="button primary" disabled={working || !!plan.conflicts.length}
              onClick={() => void sync.apply()}>{plan.first ? '첫 동기화 시작' : '변경 사항 적용'}</button>}
          </div>}
        </> : <p>아래에서 기존 폴더를 연결하거나 브라우저 저장소를 선택한 뒤 변경 사항을 확인하세요.</p>}
      </>}
      {(activity || message) && <p className="sync-feedback" role="status">{activity || message}</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
    </section>

    <section className="settings-panel">
      <div className="settings-heading"><div className="folder-icon"><Folder size={20}/></div>
        <div><h2>저장 폴더</h2><p>{folder ? (folder.name || '브라우저 저장소') + ' · ' + connectionStatus : '기존 ProjectDesk 폴더를 선택하면 문서와 보드를 그대로 불러옵니다.'}</p></div>
      </div>
      <div className="settings-actions">
        {!folder && <button className="button primary" disabled={!supported || working} onClick={() => void connect(false)}>저장 폴더 연결</button>}
        {!folder && <button className="button" disabled={working || !navigator.storage?.getDirectory} onClick={() => void connect(false, true)}>브라우저 저장소 사용</button>}
        {folder && <>
          <button className="button" disabled={working} onClick={() => void connect(true)}>다시 연결</button>
          <button className="button" disabled={!supported || working} onClick={() => void connect(false)}>다른 폴더 선택</button>
          <button className="button danger" disabled={working} onClick={() => void disconnect()}>연결 해제</button>
        </>}
      </div>
      <p>연결 해제 시 파일은 유지됩니다. 브라우저 저장소는 사이트 데이터를 지우면 삭제됩니다.</p>
    </section>

    <section className="settings-panel">
      <div className="settings-heading"><div className="folder-icon"><Database size={20}/></div>
        <div><h2>데이터 관리</h2><p>프로젝트, 문서, 첨부 및 이전 업무 폴더를 새 폴더에 복사합니다.</p></div>
        <button className="button" disabled={!root || !supported || working} onClick={() => void sync.exportData()}><Download size={14}/>백업 내보내기</button>
      </div>
      <p className="sync-note"><ShieldCheck size={16}/>동기화 대상은 cards·업무의 Markdown과 업무 번호, 프로젝트 폴더, attachments의 첨부 파일입니다. 파일당 최대 2.25 MB이며 숨김 파일과 외부 링크 대상은 제외됩니다.</p>
    </section>
  </div>
}
