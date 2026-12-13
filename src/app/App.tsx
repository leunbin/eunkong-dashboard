import { initializeStudio, useStudio } from '../features/projects/useStudio'
import { RelatedNotes } from '../features/projects/Studio'
import { SyncFailureDialog } from '../features/settings/SyncFailureDialog'
import { useIssues } from '../features/projects/useIssues'
import { IssueConnection } from '../features/projects/IssueConnection'
import { useSync } from '../features/settings/useSync'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { localDay } from '../storage/dates'
import { filterTasks, WorkFilters, type Filters } from '../features/work/WorkFilters'
import { Check, ChevronRight, FolderOpen, GitBranch, Menu } from 'lucide-react'
import { ProjectSidebar, type CategoryForm } from '../features/projects/ProjectSidebar'
import { ProjectsHome } from '../features/projects/ProjectsHome'
import { findProject, readProject } from '../features/projects/readProject'
import { SettingsPanel } from '../features/settings/SettingsPanel'
import { CardStatusMenu } from '../features/work/CardStatusMenu'
import { useWorkDraft, type Draft } from '../features/work/useWorkDraft'
import { WorkBoard, type CardMenu } from '../features/work/WorkBoard'
import { WorkDocument } from '../features/work/WorkDocument'
import { ProjectView, type ProjectEdit } from '../features/work/ProjectView'
import { categoryKey, createCategory, deleteCategory, readCategories, renameCategory } from '../storage/categories'
import { deleteCard, readCards, saveNewWork, writeCard } from '../storage/cards'
import { ConflictError, statusLabels, type Card, type Category, type Status, type Vault } from '../storage/types'
import { openVault, rememberFolder } from '../storage/vault'
import { documentRoute, draftPath, type DocumentRoute } from './documentRoute'

const permission = { mode: 'readwrite' } as const

function messageFor(error: unknown, fallback: string) {
  if (error instanceof ConflictError) return error.message
  if (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
    return '폴더 접근 권한이 없습니다. 설정에서 다시 연결해 주세요.'
  }
  return fallback
}

export function App() {
  const [view, setView] = useState<'home' | 'project' | 'settings'>(() => new URLSearchParams(location.search).has('login') ? 'settings' : 'home')
  const [folder, setFolder] = useState<FileSystemDirectoryHandle>()
  const [vault, setVault] = useState<Vault>()
  const [rootVault, setRootVault] = useState<Vault>()
  const [categories, setCategories] = useState<Category[]>([])
  const [category, setCategory] = useState<Category>()
  const [projectMode, setProjectMode] = useState<'board' | 'list'>('board')
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [projectEdit, setProjectEdit] = useState<ProjectEdit>()
  const projectMutation = useRef(false)
  const [categoryForm, setCategoryForm] = useState<CategoryForm>()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [cards, setCards] = useState<Card[]>([])
  const [filters, setFilters] = useState<Filters>({})
  const visibleCards = filterTasks(cards, filters)
  const [unreadable, setUnreadable] = useState(0)
  const [working, setWorking] = useState(true)
  const sync = useSync(rootVault?.root, async handle => {
    applyFolder(handle, await load(handle))
  }, setWorking)
  const studio = useStudio(category, sync.changed)
  const origin = useRef<{card:string;note:string} | undefined>(undefined)
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()
  const [toast, setToast] = useState<{ text: string }>()
  const [draft, setDraft] = useState<Draft>()
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const writeInProgress = useRef(false)
  const [saved, setSaved] = useState(false)
  const [editorBusy, setEditorBusy] = useState(false)
  const [dragging, setDragging] = useState('')
  const [drop, setDrop] = useState<Status>()
  const [cardMenu, setCardMenu] = useState<CardMenu>()
  const supported = typeof window.showDirectoryPicker === 'function'
  const existing = cards.find(card => card.id === draft?.card.id)
  const { body, title, dirty, relativeRoot } = useWorkDraft(
    draft, existing, category?.path.length ?? 0, !saving && !deleting && !editorBusy && !saveError, save,
  )
  const issues = useIssues({
    root: rootVault, categories, active: category, connected: sync.session.connected,
    onCard(project, card) {
      sync.changed()
      if (view === 'home') setCategories(current => [...current])
      if (!category || categoryKey(project.path) !== categoryKey(category.path)) return
      upsertCard(card)
      setDraft(current => current?.card.id === card.id ? {
        ...current, card: { ...current.card, source: card.source, issueUrl: card.issueUrl, updatedAt: card.updatedAt }
      } : current)
    },
  })
  const autoRename = useEffectEvent(() => { void saveProjectName() })

  useEffect(() => {
    if (!projectEdit?.name.trim() || projectEdit.error || working || projectEdit.name.trim() === category?.directory.name) return
    const timer = window.setTimeout(autoRename, 700)
    return () => window.clearTimeout(timer)
  }, [projectEdit, working, category?.directory.name])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(undefined), 4000)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (draft) {
      window.scrollTo(0, 0)
      document.getElementById('work-title')?.focus({ preventScroll: true })
    }
  }, [draft?.card.id])

  async function load(handle: FileSystemDirectoryHandle) {
    const root = await openVault(handle)
    const tree = await readCategories(root.cards)
    const route = documentRoute()
    return { root, tree, route, project: await readProject(root, tree, undefined, route) }
  }

  function applyProject(project: Awaited<ReturnType<typeof readProject>>, mode: typeof projectMode, route?: DocumentRoute) {
    setFilters({})
    setVault(project.vault)
    setCategory(project.category)
    setCards(project.cards)
    setUnreadable(project.unreadable)
    setProjectMode(mode)
    if (!route) return
    if (route.kind === 'note') {
      if (!project.category) return setNotice({text:'문서의 프로젝트를 찾을 수 없습니다.',error:true})
      const key = 'studio/'+project.category.path.join('/')
      sessionStorage.setItem(key,'문서')
      sessionStorage.setItem(key+':note',route.id)
      window.dispatchEvent(new CustomEvent('studio-note',{detail:key}))
      history.replaceState(null,'',location.pathname+location.search)
    } else if (project.document) openDraft(project.document)
    else if (route.kind === 'new' && project.category) openDraft(newCard('backlog', route.path))
    else setNotice({ text: '해당 업무를 찾을 수 없습니다.', error: true })
  }

  function applyFolder(handle: FileSystemDirectoryHandle, data: Awaited<ReturnType<typeof load>>) {
    setFolder(handle)
    setRootVault(data.root)
    setCategories(data.tree)
    applyProject(data.project, data.route ? 'list' : 'board', data.route)
    if (data.route) setView(data.project.category ? 'project' : 'home')
    setCategoryForm(undefined)
    setExpanded(new Set())
  }

  useEffect(() => {
    if (!navigator.storage?.getDirectory && !supported) {
      setWorking(false)
      return
    }
    void (async () => {
      try {
        const handle = await rememberFolder('get')
        if (handle) {
          setFolder(handle)
          if (await handle.queryPermission(permission) === 'granted') applyFolder(handle, await load(handle))
        }
      } catch (error) {
        setNotice({ text: messageFor(error, '저장 폴더를 불러올 수 없습니다.'), error: true })
      } finally {
        setWorking(false)
      }
    })()
  }, [supported])

  useEffect(() => {
    if (!dirty && !saving && !deleting && !editorBusy) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, saving, deleting, editorBusy])

  function closeDraft(clearRoute = true) {
    if (writeInProgress.current || editorBusy) return false
    if (dirty && !window.confirm('저장하지 않은 변경 사항이 있습니다. 편집을 닫을까요?')) return false
    if (clearRoute && documentRoute()) history.replaceState(null, '', location.pathname + location.search)
    setDraft(undefined)
    setSaveError('')
    setDeleteError('')
    return true
  }

  function navigate(next: typeof view) {
    if (!studio.canLeave() || projectMutation.current || (draft && !closeDraft())) return false
    setCategoryForm(undefined)
    setProjectEdit(undefined)
    setCardMenu(undefined)
    setSidebarOpen(false)
    setView(next)
    return true
  }

  async function openProject(next?: Category, mode: typeof projectMode = 'board', route?: DocumentRoute) {
    if (working || !studio.canLeave() || projectMutation.current || !rootVault || (!route && draft && !closeDraft())) return
    setWorking(true)
    setCategoryForm(undefined)
    setProjectEdit(undefined)
    setCardMenu(undefined)
    try {
      const project = await readProject(rootVault, categories, next, route)
      setNotice(undefined)
      applyProject(project, mode, route)
      setView(project.category ? 'project' : 'home')
      setSidebarOpen(false)
    } catch (error) {
      setNotice({ text: messageFor(error, '프로젝트의 업무를 불러올 수 없습니다.'), error: true })
    } finally {
      setWorking(false)
    }
  }

  useEffect(() => {
    function handleRoute() {
      const route = documentRoute()
      if (draft && new URL(draftPath(draft.card, category), location.href).hash === location.hash) return
      if (draft && !closeDraft(false)) {
        history.replaceState(null, '', draftPath(draft.card, category))
        return
      }
      if (route) void openProject(undefined, 'list', route)
    }
    window.addEventListener('hashchange', handleRoute)
    return () => window.removeEventListener('hashchange', handleRoute)
  })

  function startCategory(parent?: Category) {
    if (working || !studio.canLeave() || (draft && !closeDraft())) return
    setCategoryForm({ parent, name: '' })
  }

  function toggleCategory(key: string) {
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function addCategory() {
    if (!rootVault || !categoryForm || working) return
    const { parent, name } = categoryForm
    setWorking(true)
    try {
      const directory = await createCategory(parent?.directory ?? rootVault.cards, name)
      if (categoryForm.development) await initializeStudio(directory)
      sync.changed()
      const path = [...(parent?.path ?? []), directory.name]
      const tree = await readCategories(rootVault.cards)
      setCategories(tree)
      setExpanded(current => new Set([...current, ...path.slice(0, -1).map((_, index) => categoryKey(path.slice(0, index + 1)))]))
      const scope = { ...rootVault, cards: directory }
      const result = await readCards(scope)
      setVault(scope)
      setCategory({ path, directory, children: [] })
      setProjectMode('board')
      setFilters({})
      setCards(result.cards)
      setUnreadable(result.unreadable)
      setCategoryForm(undefined)
      setNotice(undefined)
      setSidebarOpen(false)
      setView('project')
    } catch (error) {
      setCategoryForm({ ...categoryForm, error: error instanceof Error && !(error instanceof DOMException)
        ? error.message : messageFor(error, '폴더를 만들 수 없습니다.') })
    } finally {
      setWorking(false)
    }
  }

  function editProjectName() {
    if (!category || working || projectMutation.current) return
    setProjectEdit({ name: category.directory.name })
  }

  async function saveProjectName() {
    if (!rootVault || !category || !projectEdit || projectMutation.current || working) return
    if (projectEdit.name.trim().normalize('NFC') === category.directory.name.normalize('NFC')) {
      setProjectEdit(undefined)
      return
    }

    projectMutation.current = true
    setWorking(true)
    setNotice(undefined)
    let renamed = false
    try {
      const path = await renameCategory(rootVault, category, projectEdit.name)
      renamed = true
      sync.changed()
      const tree = await readCategories(rootVault.cards)
      await issues.relocate(category, path, tree)
      const selected = findProject(tree, path)
      if (!selected) throw new Error('이름을 바꾼 프로젝트를 다시 불러올 수 없습니다.')
      const project = await readProject(rootVault, tree, selected)
      const oldKey = categoryKey(category.path)
      const newKey = categoryKey(path)
      setExpanded(current => new Set([...current].map(key =>
        key === oldKey || key.startsWith(oldKey + '/') ? newKey + key.slice(oldKey.length) : key)))
      setCategories(tree)
      applyProject(project, projectMode)
      setProjectEdit(undefined)
      setToast({ text: '프로젝트 이름을 변경했습니다.' })
    } catch (error) {
      const description = error instanceof Error && !(error instanceof DOMException)
        ? error.message : '프로젝트 이름을 변경할 수 없습니다.'
      if (renamed) {
        setProjectEdit(undefined)
        setView('home')
        setNotice({ text: description, error: true })
      } else {
        setProjectEdit({ name: projectEdit.name, error: description })
      }
    } finally {
      projectMutation.current = false
      setWorking(false)
    }
  }

  async function removeProject() {
    if (!rootVault || !category || working || projectMutation.current) return
    if (!window.confirm('‘' + category.directory.name + '’ 프로젝트와 하위 폴더 및 문서를 모두 삭제할까요? 이 작업은 복구할 수 없습니다.')) return

    projectMutation.current = true
    setWorking(true)
    setNotice(undefined)
    setCardMenu(undefined)
    try {
      await deleteCategory(rootVault, category)
      await issues.relocate(category)
      sync.changed()
      const prefix = categoryKey(category.path)
      setExpanded(current => new Set([...current].filter(key => key !== prefix && !key.startsWith(prefix + '/'))))
      setCategory(undefined)
      setVault(rootVault)
      setCards([])
      setUnreadable(0)
      setProjectEdit(undefined)
      setView('home')
      setToast({ text: '프로젝트를 삭제했습니다.' })
      setCategories(await readCategories(rootVault.cards))
    } catch (error) {
      setNotice({ text: messageFor(error, '프로젝트 폴더를 처리할 수 없습니다.'), error: true })
    } finally {
      projectMutation.current = false
      setWorking(false)
    }
  }

  async function connect(reuse: boolean, browser = false) {
    if ((!browser && !supported) || working || sync.activity) return
    setWorking(true)
    setNotice(undefined)
    try {
      const handle = browser ? await (await navigator.storage.getDirectory()).getDirectoryHandle('ProjectDesk', { create: true })
        : reuse && folder ? folder : await window.showDirectoryPicker(permission)
      if (reuse && folder && await handle.requestPermission(permission) !== 'granted') {
        setVault(undefined)
        setRootVault(undefined)
        setCategory(undefined)
        setCategories([])
        setCards([])
        setUnreadable(0)
        setNotice({ text: '폴더 권한이 거부되었습니다. 다시 연결하거나 다른 폴더를 선택해 주세요.', error: true })
        return
      }
      const data = await load(handle)
      applyFolder(handle, data)
      try {
        await rememberFolder('set', handle)
        setToast({ text: '저장 폴더를 연결했습니다.' })
      } catch {
        setNotice({ text: '폴더는 연결되었지만 브라우저에 연결을 기억할 수 없습니다.', error: true })
      }
    } catch (error) {
      setNotice(error instanceof DOMException && error.name === 'AbortError'
        ? { text: '폴더 선택이 취소되었습니다.' }
        : { text: messageFor(error, '폴더를 연결할 수 없습니다. 다시 시도해 주세요.'), error: true })
    } finally {
      setWorking(false)
    }
  }

  async function disconnect() {
    setWorking(true)
    try {
      await rememberFolder('clear')
      setFolder(undefined)
      setVault(undefined)
      setRootVault(undefined)
      setCategory(undefined)
      setCategories([])
      setExpanded(new Set())
      setCards([])
      setUnreadable(0)
      setNotice({ text: '폴더 연결을 해제했습니다. 기존 파일은 그대로 유지됩니다.' })
    } catch {
      setNotice({ text: '폴더 연결을 해제할 수 없습니다.', error: true })
    } finally {
      setWorking(false)
    }
  }

  function openDraft(card: Card) {
    setSaveError('')
    setDeleteError('')
    setSaved(false)
    setDraft({ card, text: card.body, initialStatus: card.status })
  }

  function begin(card: Card) {
    if (working || !vault || (draft && !closeDraft())) return
    history.pushState(null, '', draftPath(card, category))
    openDraft(card)
  }

  function newCard(status: Status, projectPath = category?.path): Card {
    const now = new Date().toISOString()
    return { id: crypto.randomUUID(), title: '', status, startDate: localDay(new Date(now)), createdAt: now, updatedAt: now, body: '', source: null, projectPath }
  }

  function create(status: Status = 'backlog') {
    begin(newCard(status))
  }

  function commit(card: Card) {
    sync.changed()
    issues.saved(card, cards.find(item => item.id === card.id))
    upsertCard(card)
  }

  function upsertCard(card: Card) {
    setCards(current => [card, ...current.filter(item => item.id !== card.id)]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
  }

  async function save() {
    if (!draft || !vault || writeInProgress.current || editorBusy || !dirty) return
    writeInProgress.current = true
    setSaving(true)
    setSaveError('')
    try {
      const input = { ...draft.card, title, body }
      const card = input.source === null ? await saveNewWork(vault, input) : await writeCard(vault, input)
      if (card.workNumber && documentRoute()?.kind === 'new') history.replaceState(null, '', draftPath(card, category))
      commit(card)
      if (origin.current?.card === card.id) {
        const noteId = origin.current.note
        studio.update({notes: studio.data.notes.map(n => n.id === noteId ? {...n,tasks:[...n.tasks,card.id]} : n)})
        origin.current = undefined
      }
      if (existing && existing.status !== card.status) {
        setToast({ text: '업무를 ‘' + statusLabels[card.status] + '’ 상태로 변경했습니다.' })
      }
      setDraft(current => current?.card.id === card.id ? {
        ...current,
        card: { ...card, title: current.card.title, status: current.card.status,
          issueUrl: current.card.issueUrl, githubReviews: current.card.githubReviews, reviewNotes: current.card.reviewNotes, startDate: current.card.startDate, dueDate: current.card.dueDate },
      } : current)
      setSaved(true)
    } catch (error) {
      setSaveError(messageFor(error, '카드를 저장할 수 없습니다. 작성 중인 내용은 유지됩니다.'))
    } finally {
      writeInProgress.current = false
      setSaving(false)
    }
  }

  async function removeWork() {
    if (!draft || draft.card.source === null || !vault || writeInProgress.current || editorBusy) return
    const label = draft.card.title.trim() || '제목 없음'
    if (!window.confirm('‘' + label + '’ 문서를 삭제할까요? 문서와 저장하지 않은 변경 사항은 복구할 수 없습니다.')) return

    writeInProgress.current = true
    setDeleting(true)
    setDeleteError('')
    try {
      await deleteCard(vault, draft.card)
      sync.changed()
      setCards(current => current.filter(card => card.id !== draft.card.id))
      history.replaceState(null, '', location.pathname + location.search)
      setDraft(undefined)
      setSaveError('')
      setProjectMode('list')
      setNotice(undefined)
      setToast({ text: '문서를 삭제했습니다.' })
    } catch (error) {
      setDeleteError(messageFor(error, '문서를 삭제할 수 없습니다.'))
    } finally {
      writeInProgress.current = false
      setDeleting(false)
    }
  }

  async function move(id: string, status: Status) {
    const card = cards.find(item => item.id === id)
    if (!vault || !card || card.status === status || working || draft) return
    setWorking(true)
    setNotice(undefined)
    try {
      commit(await writeCard(vault, { ...card, status }))
      setToast({ text: '업무를 ‘' + statusLabels[status] + '’ 상태로 변경했습니다.' })
    } catch (error) {
      setNotice({ text: messageFor(error, '카드 상태를 저장할 수 없습니다.'), error: true })
    } finally {
      setWorking(false)
    }
  }

  const connectionStatus = vault ? '연결됨' : folder ? '권한 확인 필요' : '연결되지 않음'

  const projectName = category?.directory.name ?? ''
  const connectPanel = !vault && <section className="home-connect" aria-label="저장소 연결">
    <p>{!supported ? '설정에서 브라우저 저장소를 사용할 수 있어요.'
      : folder ? '저장된 업무를 보려면 ‘' + folder.name + '’ 폴더에 다시 연결하세요.'
      : '프로젝트와 문서는 연결한 폴더에 저장됩니다.'}</p>
    <div className="home-connect-actions">
      <button className="button" disabled={working} onClick={() => navigate('settings')}>
        <GitBranch size={15} aria-hidden="true"/> {sync.session.connected ? 'GitHub 설정' : 'GitHub 연결'}
      </button>
      <button className="button primary" disabled={!supported || working} onClick={() => void connect(Boolean(folder))}>
        <FolderOpen size={16} aria-hidden="true"/> {folder ? '다시 연결' : '저장 폴더 연결'}
      </button>
    </div>
  </section>

  return <div className="shell">
    {sync.prompt && <SyncFailureDialog error={sync.error} connected={sync.session.connected}
      retry={sync.prompt === 'upload' && sync.session.connected ? sync.retryUpload : undefined}
      busy={working || saving || deleting || editorBusy} dismiss={sync.dismissPrompt}
      review={() => {
        if (!navigate('settings')) return
        sync.dismissPrompt()
        if (sync.session.connected) void sync.inspect()
      }} />}
    <div className="toast-region" role="status" aria-atomic="true">
      {toast && <div className="toast"><Check size={16} aria-hidden="true" />{toast.text}</div>}
    </div>
    {sidebarOpen && <button className="mobile-scrim" aria-hidden="true" tabIndex={-1} onClick={() => setSidebarOpen(false)} />}
    <ProjectSidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} view={view} working={working}
          navigate={navigate} canCreateProject={!!rootVault} startCategory={startCategory} categoryForm={categoryForm}
          setCategoryForm={setCategoryForm} addCategory={addCategory} categories={categories} category={category}
          expanded={expanded} toggleCategory={toggleCategory} openProject={openProject} folder={folder}
          connected={!!vault} syncStatus={sync.status} connectionStatus={connectionStatus} />

    <main>
      <header className="topbar">
        <button className="icon-button mobile-menu" aria-label="사이드바 열기" aria-controls="sidebar"
          aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(true)}><Menu size={19} /></button>
        <span>작업공간</span><ChevronRight size={13} />
        {view === 'settings' ? <strong>설정</strong> : view === 'home' ? <strong>홈</strong> : <>
          <span className="breadcrumb"><strong>{category ? category.path[0] : projectName}</strong></span>
          {category?.path.slice(1).map((name, index) => <span className="breadcrumb" key={index}><ChevronRight size={13} /><span>{name}</span></span>)}
          {draft && <><ChevronRight size={13} /><span>{draft.card.workNumber ? '#' + draft.card.workNumber : draft.card.source === null ? '새 업무' : '업무 상세'}</span></>}
        </>}
      </header>
      {studio.failed && <p role="alert" className="notice error">{studio.state} <button className="button" onClick={() => studio.update({})}>다시 저장</button></p>}
      <div className={draft ? undefined : 'workspace'}>
        {draft && vault ? <WorkDocument related={studio.data.enabled && <RelatedNotes model={studio} card={draft.card}/>} key={draft.card.id} connected={issues.connected} binding={issues.link} issuePicker={issues.issuePicker}
          issueProgress={issues.link?.pending.some(item => item.id === draft.card.id)
            ? issues.error || (issues.connected ? 'GitHub 이슈 생성 대기 중' : 'GitHub 로그인 필요') : undefined}
          projectPath={category?.path ?? draft.card.projectPath} draft={draft} vault={vault} saving={saving} deleting={deleting}
          editorBusy={editorBusy} closeDraft={closeDraft} projectMode={projectMode} saveError={saveError}
          dirty={dirty} saved={saved} save={save} removeWork={removeWork}
          deleteError={deleteError} setDraft={setDraft} relativeRoot={relativeRoot} setEditorBusy={setEditorBusy} /> : view === 'home' ? <ProjectsHome rootVault={rootVault} working={working} setSidebarOpen={setSidebarOpen} startCategory={startCategory}
          connectPanel={connectPanel} notice={notice} openProject={openProject} categories={categories} /> : view === 'project' ? <ProjectView key={JSON.stringify(category?.path)} repo={issues.link?.repo} studio={studio} allCards={cards}
          fromNote={(note,title) => {
            const card = {...newCard('backlog'),title}
            origin.current = {card:card.id,note}
            begin(card)
          }} category={category} projectEdit={projectEdit} working={working}
          setProjectEdit={setProjectEdit} saveProjectName={saveProjectName} isProjectMutating={() => projectMutation.current}
          editProjectName={editProjectName} projectName={projectName} vault={vault} create={create}
          removeProject={removeProject} projectMode={projectMode} onModeChange={mode => {
            setCardMenu(undefined)
            setProjectMode(mode)
          }} notice={notice} unreadable={unreadable} cards={visibleCards} begin={begin}
          issueConnection={category && <IssueConnection key={JSON.stringify([category.path, issues.link?.repo])} project={projectName}
            issues={issues} settings={() => navigate('settings')} />}
          filters={<WorkFilters value={filters} count={visibleCards.length} total={cards.length}
            onChange={next => { setCardMenu(undefined); setFilters(next) }} />}
          board={<WorkBoard cards={visibleCards} drop={drop} dragging={dragging} hasDraft={!!draft}
            working={working} setDrop={setDrop} setDragging={setDragging} move={move}
            vault={vault} create={create} cardMenu={cardMenu} setCardMenu={setCardMenu} begin={begin} />}
        /> : <SettingsPanel sync={sync} root={rootVault?.root} folder={folder} connectionStatus={connectionStatus} supported={supported} working={working || !!sync.activity}
          connect={connect} disconnect={disconnect} notice={notice} />}
      </div>
    </main>

    {cardMenu && <CardStatusMenu cardMenu={cardMenu} setCardMenu={setCardMenu} move={move} />}

  </div>
}
