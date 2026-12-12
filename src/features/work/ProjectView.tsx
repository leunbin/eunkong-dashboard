import type { ReactNode } from 'react'
import { ChartNoAxesColumnDecreasing, List, Plus } from 'lucide-react'
import type { Card, Category, Vault } from '../../storage/types'
import { WorkList } from './WorkList'

export type ProjectEdit = { name: string; error?: string }

type Props = {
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
  filters: ReactNode
  board: ReactNode
}

export function ProjectView({
  category, projectEdit, working, setProjectEdit, saveProjectName, isProjectMutating,
  editProjectName, projectName, vault, create, removeProject, projectMode,
  onModeChange, notice, unreadable, cards, begin, board, filters,
}: Props) {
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
        {category && <button className="button danger" disabled={working || !!projectEdit} onClick={() => void removeProject()}>
          프로젝트 삭제
        </button>}
      </div>
    </div>
    <div className="project-views" role="group" aria-label="프로젝트 보기">
      <button type="button" aria-pressed={projectMode === 'board'} onClick={() => onModeChange('board')}>
        <ChartNoAxesColumnDecreasing className="board-icon" size={16} /> 보드 보기
      </button>
      <button type="button" aria-pressed={projectMode === 'list'} onClick={() => onModeChange('list')}>
        <List size={16} /> 목록 보기
      </button>
    </div>
    {filters}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={'notice' + (notice.error ? ' error' : '')}>{notice.text}</p>}
    {unreadable > 0 && <p className="notice" role="status">카드 형식과 일치하지 않거나 읽을 수 없는 파일 {unreadable}개가 있습니다.</p>}
    {projectMode === 'list' ? <WorkList cards={cards} onOpen={begin} working={working} /> : board}
  </>
}
