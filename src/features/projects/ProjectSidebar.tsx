import { House, LayoutPanelLeft, Plus, Settings, X } from 'lucide-react'
import { CategoryTree } from './CategoryTree'
import { categoryKey } from '../../storage/categories'
import type { Category } from '../../storage/types'

export type CategoryForm = { development?: boolean; parent?: Category; name: string; error?: string }

type Props = {
  sidebarOpen: boolean
  setSidebarOpen: (open: boolean) => void
  view: 'home' | 'project' | 'settings'
  working: boolean
  navigate: (view: 'home' | 'settings') => void
  canCreateProject: boolean
  startCategory: (parent?: Category) => void
  categoryForm: CategoryForm | undefined
  setCategoryForm: (form?: CategoryForm) => void
  addCategory: () => Promise<void>
  categories: Category[]
  category: Category | undefined
  expanded: Set<string>
  toggleCategory: (key: string) => void
  openProject: (category?: Category) => Promise<void>
  folder: FileSystemDirectoryHandle | undefined
  connected: boolean
  syncStatus: string
  connectionStatus: string
}

export function ProjectSidebar({
  sidebarOpen, setSidebarOpen, view, working, navigate, canCreateProject, startCategory,
  categoryForm, setCategoryForm, addCategory, categories, category, expanded, toggleCategory,
  openProject, folder, connected, connectionStatus, syncStatus,
}: Props) {
  return <aside className={'sidebar' + (sidebarOpen ? ' sidebar-open' : '')} id="sidebar">
    <div className="brand"><span className="brand-icon"><LayoutPanelLeft size={17} /></span> ProjectDesk
      <button className="icon-button mobile-close" aria-label="사이드바 닫기" onClick={() => setSidebarOpen(false)}><X size={17} /></button>
    </div>
    <nav aria-label="작업공간">
      <button className={view === 'home' ? 'nav active' : 'nav'}
        aria-current={view === 'home' ? 'page' : undefined}
        disabled={working} onClick={() => navigate('home')}><House size={17} /> 홈</button>
      <div className="category-heading"><h2>프로젝트</h2>
        <button className="icon-button" aria-label="프로젝트 추가" title="프로젝트 추가"
          disabled={!canCreateProject || working} onClick={() => startCategory()}><Plus size={17} /></button>
      </div>
      {categoryForm && <form className="category-form" onSubmit={event => {
        event.preventDefault()
        void addCategory()
      }} onKeyDown={event => {
        if (event.key === 'Escape' && !working) setCategoryForm(undefined)
      }}>
        <label>{categoryForm.parent ? categoryForm.parent.directory.name + ' 하위 폴더' : '새 프로젝트'}
          <input autoFocus required disabled={working} aria-label="폴더 이름" placeholder="폴더 이름"
            value={categoryForm.name} onChange={event => setCategoryForm({ ...categoryForm, name: event.target.value, error: undefined })} />
        </label>
        <label>프로젝트 유형
          <select className="button" disabled={working} value={categoryForm.development ? 'dev' : 'basic'}
            onChange={e => setCategoryForm({...categoryForm,development:e.target.value === 'dev'})}>
            <option value="basic">일반 프로젝트</option><option value="dev">개발 프로젝트</option>
          </select>
        </label>
        {categoryForm.error && <p role="alert">{categoryForm.error}</p>}
        <div>
          <button className="button small quiet" type="button" disabled={working} onClick={() => setCategoryForm(undefined)}>취소</button>
          <button className="button small primary" disabled={working || !categoryForm.name.trim()}>만들기</button>
        </div>
      </form>}
      <CategoryTree categories={categories} active={view === 'project' && category ? categoryKey(category.path) : undefined}
        expanded={expanded} busy={working} onToggle={toggleCategory}
        onSelect={item => void openProject(item)} onAdd={startCategory} />
    </nav>
    <div className="sidebar-footer">
      {syncStatus && <div className="sidebar-folder" role="status">{syncStatus}</div>}
      <div className="sidebar-folder" title={folder?.name}><span className={connected ? 'online' : ''} />{(connected && folder?.name) || connectionStatus}</div>
      <button className={view === 'settings' ? 'nav active' : 'nav'} aria-current={view === 'settings' ? 'page' : undefined} disabled={working} onClick={() => navigate('settings')}>
        <Settings size={18} /> 설정
      </button>
    </div>
  </aside>
}
