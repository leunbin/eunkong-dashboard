import { Studio } from '../projects/Studio'
import type { StudioModel } from '../projects/useStudio'
import { useRef, useState, type ReactNode } from 'react'
import { ChartNoAxesColumnDecreasing, List, Plus, Settings, Trash2, X } from 'lucide-react'
import type { Card, Category, Vault } from '../../storage/types'
import { WorkList } from './WorkList'

export type ProjectEdit = { name: string; error?: string }

type Props = {
  repo?: string
  studio: StudioModel
  allCards: Card[]
  fromNote: (id:string,title:string) => void
  category: Category | undefined
  projectEdit: ProjectEdit | undefined
  working: boolean
  setProjectEdit: (edit?: ProjectEdit) => void
  saveProjectName: () => Promise<void>
  isProjectMutating: () => boolean
  editProjectName: () => void
  projectName: string
  vault: Vault | undefined
  create: () => void
  removeProject: () => Promise<void>
  projectMode: 'board' | 'list'
  onModeChange: (mode: 'board' | 'list') => void
  notice: { text: string; error?: boolean } | undefined
  unreadable: number
  cards: Card[]
  begin: (card: Card) => void
  issueConnection: ReactNode
  filters: ReactNode
  board: ReactNode
}

export function ProjectView({
  repo, studio, allCards, fromNote, category, projectEdit, working, setProjectEdit, saveProjectName, isProjectMutating,
  editProjectName, projectName, vault, create, removeProject, projectMode,
  onModeChange, notice, unreadable, cards, begin, board, filters, issueConnection,
}: Props) {
  const settings = useRef<HTMLDialogElement>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  return <>
    <div className="page-heading">
      <div className="project-heading">
        {category && projectEdit ? <input className="project-title-input" aria-label="프로젝트 이름"
          autoFocus readOnly={working} value={projectEdit.name}
          onFocus={event => event.currentTarget.select()}
          onChange={event => setProjectEdit({ name: event.target.value })}
          onBlur={() => { if (!projectEdit.error) void saveProjectName() }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape' && !isProjectMutating()) setProjectEdit(undefined)
            if (event.key === 'Enter') void saveProjectName()
          }} /> : <h1>{category ? <button type="button" className="project-title" disabled={working}
            title="더블클릭하여 이름 수정" onDoubleClick={editProjectName} onKeyDown={event => {
              if (event.key === 'Enter' || event.key === 'F2') {
                event.preventDefault()
                editProjectName()
              }
            }}>{projectName}</button> : projectName}</h1>}
        {projectEdit?.error && <p className="project-name-error" role="alert">{projectEdit.error}</p>}
      </div>
      <div className="project-actions">
        <button className="button primary" disabled={!vault || working || !!projectEdit} onClick={() => create()}><Plus size={17} /> 새 업무</button>
        {category && <button type="button" className="button" aria-haspopup="dialog"
          disabled={working || !!projectEdit} onClick={() => {
            setSettingsOpen(true)
            settings.current?.showModal()
          }}>
          <Settings size={16}/> 프로젝트 설정
        </button>}
      </div>
    </div>
    {category && <dialog className="project-settings" ref={settings} aria-labelledby="project-settings-title"
      onClose={() => setSettingsOpen(false)}>
      <header>
        <div><h2 id="project-settings-title">프로젝트 설정</h2><p>{category.path.join(' / ')}</p></div>
        <button type="button" className="icon-button" aria-label="프로젝트 설정 닫기"
          onClick={() => settings.current?.close()}><X size={18}/></button>
      </header>
      <section className="project-removal">
        <div><h3>프로젝트 유형</h3><p>일반으로 전환해도 문서와 로드맵은 보관됩니다.</p></div>
        <select className="button" aria-label="프로젝트 유형" disabled={!studio.ready || working}
          value={studio.data.enabled ? 'dev' : 'basic'} onChange={e => studio.update({enabled:e.target.value === 'dev'})}>
          <option value="basic">일반 프로젝트</option><option value="dev">개발 프로젝트</option>
        </select>
      </section>
      {settingsOpen && issueConnection}
      <section className="project-removal">
        <div><h3>프로젝트 삭제</h3><p>하위 프로젝트와 모든 문서가 함께 삭제됩니다. GitHub 저장소와 이슈는 유지됩니다.</p></div>
        <button type="button" className="button danger" disabled={working || !!projectEdit}
          onClick={() => void removeProject()}><Trash2 size={15}/> 프로젝트 삭제</button>
      </section>
      {notice?.error && <p className="notice error" role="alert">{notice.text}</p>}
    </dialog>}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={'notice' + (notice.error ? ' error' : '')}>{notice.text}</p>}
    {unreadable > 0 && <p className="notice" role="status">카드 형식과 일치하지 않거나 읽을 수 없는 파일 {unreadable}개가 있습니다.</p>}
    {!studio.ready && studio.state && <p role="alert">{studio.state}</p>}
    <Studio repo={repo} model={studio} cards={allCards} begin={begin} fromNote={fromNote} vault={vault} path={category?.path ?? []}>
    <div className="project-views" role="group" aria-label="프로젝트 보기">
      <button type="button" aria-pressed={projectMode === 'board'} onClick={() => onModeChange('board')}>
        <ChartNoAxesColumnDecreasing className="board-icon" size={16} /> 보드 보기
      </button>
      <button type="button" aria-pressed={projectMode === 'list'} onClick={() => onModeChange('list')}>
        <List size={16} /> 목록 보기
      </button>
    </div>
    {filters}
    {projectMode === 'list' ? <WorkList cards={cards} onOpen={begin} working={working} /> : board}
    </Studio>
  </>
}
