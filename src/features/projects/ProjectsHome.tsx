import type { ReactNode } from 'react'
import { ChevronRight, Folder, Plus } from 'lucide-react'
import { categoryKey } from '../../storage/categories'
import type { Category, Vault } from '../../storage/types'

type Props = {
  rootVault: Vault | undefined
  working: boolean
  setSidebarOpen: (open: boolean) => void
  startCategory: () => void
  connectPanel: ReactNode
  notice: { text: string; error?: boolean } | undefined
  openProject: (category?: Category) => Promise<void>
  categories: Category[]
}

export function ProjectsHome({
  rootVault, working, setSidebarOpen, startCategory, connectPanel, notice, openProject,
  categories,
}: Props) {
  return <>
    <div className="page-heading">
      <h1>홈</h1>
      <button className="button primary" disabled={!rootVault || working} onClick={() => {
        setSidebarOpen(true)
        startCategory()
      }}><Plus size={17} /> 새 프로젝트</button>
    </div>
    {connectPanel}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={'notice' + (notice.error ? ' error' : '')}>{notice.text}</p>}
    {rootVault && <section className="home-projects" aria-label="프로젝트">
      <h2>프로젝트</h2>
      <ul>
        <li><button type="button" disabled={working} onClick={() => void openProject()}>
          <Folder size={17} /><span>기본 프로젝트</span><ChevronRight size={16} />
        </button></li>
        {categories.map(item => <li key={categoryKey(item.path)}><button type="button" disabled={working}
          onClick={() => void openProject(item)}><Folder size={17} /><span>{item.directory.name}</span><ChevronRight size={16} /></button></li>)}
      </ul>
    </section>}
  </>
}
