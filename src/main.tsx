import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from 'react'
import { ArrowLeft, ChartNoAxesColumnDecreasing, Check, ChevronRight, Folder, FolderOpen, GripVertical, House, LayoutPanelLeft, List, Menu, Plus, Settings, X } from 'lucide-react'
import { createRoot } from 'react-dom/client'
import { CategoryTree } from './CategoryTree'
import { categoryKey, ConflictError, createCategory, deleteCard, deleteCategory, openVault, readCards, readCategories, readWork, rememberFolder, renameCategory, saveNewWork, statuses, statusLabels, writeCard, type Card, type Category, type Status, type Vault } from './storage'
import './style.css'

const DocumentBody = lazy(() => import('./DocumentBody').then(module => ({ default: module.DocumentBody })))

const dateFormat = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric' })
const permission = { mode: 'readwrite' } as const
type Draft = { card: Card; initialStatus: Status; text: string }
type DocumentRoute = { kind: 'number'; number: string; path: string[] } |
  { kind: 'new'; path: string[] } | { kind: 'legacy'; path: string[]; id: string }

const workPath = (number: string, path: string[]) => '#/업무/' + [number, ...path.map(encodeURIComponent)].join('/')

function documentRoute(): DocumentRoute | undefined {
  try {
    const [section, ...parts] = location.hash.slice(2).split('/').map(decodeURIComponent)
    if (section === '업무' && parts[0] === 'new') return { kind: 'new', path: parts.slice(1) }
    if (section === '업무' && /^\d{4,}$/.test(parts[0])) return { kind: 'number', number: parts[0], path: parts.slice(1) }
    const id = parts.at(-1)
    if (section === '문서' && id && /^[a-zA-Z0-9_-]+$/.test(id)) return { kind: 'legacy', id, path: parts.slice(0, -1) }
  } catch {
    return undefined
  }
}

function draftPath(card: Card, category?: Category) {
  if (card.workNumber) return workPath(card.workNumber, category?.path ?? [])
  const path = (category?.path ?? []).map(encodeURIComponent)
  if (card.source === null) return '#/업무/new' + (path.length ? '/' + path.join('/') : '')
  return '#/문서/' + [...path, card.id].join('/')
}

function findProject(categories: Category[], path: string[]) {
  let category: Category | undefined
  for (const name of path) {
    category = categories.find(item => item.directory.name === name)
    if (!category) return
    categories = category.children
  }
  return category
}

function* projectFolders(categories: Category[]): Generator<Category> {
  for (const category of categories) {
    yield category
    yield* projectFolders(category.children)
  }
}

async function readProject(root: Vault, categories: Category[], category?: Category, route?: DocumentRoute) {
  const oldWork = await readWork(root)
  let next = route ? findProject(categories, route.path) : category
  let vault = next ? { ...root, cards: next.directory } : root
  let local = await readCards(vault)
  let numbered: Card | undefined

  if (route?.kind === 'number' && (!route.path.length || next)) {
    const key = categoryKey(route.path)
    numbered = local.cards.find(card => card.workNumber === route.number)
      ?? oldWork.cards.find(card => card.workNumber === route.number && categoryKey(card.projectPath ?? []) === key)

    // Keep old links without a project path usable when the number has a single match.
    if (!numbered && !route.path.length) {
      const matches: { card: Card; category: Category; result: typeof local }[] = []
      for (const candidate of projectFolders(categories)) {
        const scoped = { ...root, cards: candidate.directory }
        const result = await readCards(scoped)
        const match = result.cards.find(card => card.workNumber === route.number)
          ?? oldWork.cards.find(card => card.workNumber === route.number && categoryKey(card.projectPath ?? []) === categoryKey(candidate.path))
        if (match) matches.push({ card: match, category: candidate, result })
        if (matches.length > 1) break
      }
      if (matches.length === 1) {
        const match = matches[0]
        numbered = match.card
        next = match.category
        vault = { ...root, cards: next.directory }
        local = match.result
      }
    }
  }

  const key = categoryKey(next?.path ?? [])
  const cards = [...local.cards.map(card => card.workFilename ? { ...card, projectPath: next?.path } : card),
    ...oldWork.cards.filter(card => card === numbered || categoryKey(card.projectPath ?? []) === key)]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const document = (numbered && cards.find(card => card.id === numbered.id)) ?? (route?.kind === 'legacy' && (!route.path.length || next)
    ? local.cards.find(card => card.id === route.id) : undefined)
  return { vault, cards, unreadable: local.unreadable + oldWork.unreadable, category: next, document }
}

function formatDate(value: string) {
  return Number.isNaN(Date.parse(value)) ? value : dateFormat.format(new Date(value))
}

function WorkList({ cards, onOpen, working }: { cards: Card[]; onOpen: (card: Card) => void; working: boolean }) {
  return <div className="work-list">
    <table aria-label="업무 목록">
      <thead><tr>
        <th scope="col">번호</th><th scope="col">제목</th><th scope="col">상태</th><th scope="col">수정일</th>
      </tr></thead>
      <tbody>
        {cards.map(card => <tr className="work-row" key={card.id} onClick={() => onOpen(card)}>
          <td className="card-number">{card.workNumber ? '#' + card.workNumber : '—'}</td>
          <td><button className="work-title" type="button" disabled={working}>{card.title}</button></td>
          <td><span className={'work-status ' + card.status}><span className="status-dot" aria-hidden="true" />{statusLabels[card.status]}</span></td>
          <td className="work-date">{formatDate(card.updatedAt)}</td>
        </tr>)}
        {!cards.length && <tr><td className="work-empty" colSpan={4}>등록된 업무가 없습니다.</td></tr>}
      </tbody>
    </table>
  </div>
}

function messageFor(error: unknown, fallback: string) {
  if (error instanceof ConflictError) return error.message
  if (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
    return '폴더 접근 권한이 없습니다. 설정에서 다시 연결해 주세요.'
  }
  return fallback
}

function App() {
  const [view, setView] = useState<'home' | 'project' | 'settings'>('home')
  const [folder, setFolder] = useState<FileSystemDirectoryHandle>()
  const [vault, setVault] = useState<Vault>()
  const [rootVault, setRootVault] = useState<Vault>()
  const [categories, setCategories] = useState<Category[]>([])
  const [category, setCategory] = useState<Category>()
  const [projectMode, setProjectMode] = useState<'board' | 'list'>('board')
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [projectEdit, setProjectEdit] = useState<{ name: string; error?: string }>()
  const projectMutation = useRef(false)
  const [categoryForm, setCategoryForm] = useState<{ parent?: Category; name: string; error?: string }>()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [cards, setCards] = useState<Card[]>([])
  const [unreadable, setUnreadable] = useState(0)
  const [working, setWorking] = useState(true)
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
  const [cardMenu, setCardMenu] = useState<{ id: string; status: Status; left: number; top: number; trigger: HTMLButtonElement }>()
  const cardMenuElement = useRef<HTMLDivElement>(null)
  const supported = typeof window.showDirectoryPicker === 'function'
  const existing = cards.find(card => card.id === draft?.card.id)
  const relativeRoot = draft?.card.legacyWork ? (draft.card.workFilename ? '../' : '../../')
    : '../'.repeat((category?.path.length ?? 0) + 1)
  const body = draft?.text ?? ''
  const title = draft?.card.title.trim() || '제목 없음'
  const dirty = !!draft && (existing
    ? existing.title !== title || existing.status !== draft.card.status || existing.body !== body
    : Boolean(draft.card.title.trim() || body.trim() || draft.card.status !== draft.initialStatus))
  const pending = !!draft && dirty && !saving && !deleting && !editorBusy && !saveError
  const autoSave = useEffectEvent(() => { void save() })
  const autoRename = useEffectEvent(() => { void saveProjectName() })

  useEffect(() => {
    if (!projectEdit?.name.trim() || projectEdit.error || working || projectEdit.name.trim() === category?.directory.name) return
    const timer = window.setTimeout(autoRename, 700)
    return () => window.clearTimeout(timer)
  }, [projectEdit, working, category?.directory.name])

  useEffect(() => {
    if (!cardMenu) return
    cardMenuElement.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return
      if (!cardMenuElement.current?.contains(event.target) && !cardMenu.trigger.contains(event.target)) setCardMenu(undefined)
    }
    const closeOnMove = (event: Event) => {
      if (!(event.target instanceof Node && cardMenuElement.current?.contains(event.target))) setCardMenu(undefined)
    }
    document.addEventListener('pointerdown', closeOutside)
    window.addEventListener('scroll', closeOnMove, true)
    window.addEventListener('resize', closeOnMove)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      window.removeEventListener('scroll', closeOnMove, true)
      window.removeEventListener('resize', closeOnMove)
    }
  }, [cardMenu])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(undefined), 4000)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(autoSave, 500)
    return () => window.clearTimeout(timer)
  }, [pending, draft?.card.id])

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
    setVault(project.vault)
    setCategory(project.category)
    setCards(project.cards)
    setUnreadable(project.unreadable)
    setProjectMode(mode)
    if (!route) return
    if (project.document) openDraft(project.document)
    else if (route.kind === 'new' && (!route.path.length || project.category)) openDraft(newCard('backlog', route.path))
    else setNotice({ text: '해당 업무를 찾을 수 없습니다.', error: true })
  }

  function applyFolder(handle: FileSystemDirectoryHandle, data: Awaited<ReturnType<typeof load>>) {
    setFolder(handle)
    setRootVault(data.root)
    setCategories(data.tree)
    applyProject(data.project, data.route ? 'list' : 'board', data.route)
    if (data.route) setView('project')
    setCategoryForm(undefined)
    setExpanded(new Set())
  }

  useEffect(() => {
    if (!supported) {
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
    if (projectMutation.current) return
    if (draft && !closeDraft()) return
    setCategoryForm(undefined)
    setProjectEdit(undefined)
    setCardMenu(undefined)
    setSidebarOpen(false)
    setView(next)
  }

  async function openProject(next?: Category, mode: typeof projectMode = 'board', route?: DocumentRoute) {
    if (working || projectMutation.current || !rootVault || (!route && draft && !closeDraft())) return
    setWorking(true)
    setCategoryForm(undefined)
    setProjectEdit(undefined)
    setCardMenu(undefined)
    try {
      const project = await readProject(rootVault, categories, next, route)
      setNotice(undefined)
      applyProject(project, mode, route)
      setView('project')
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
    if (working || (draft && !closeDraft())) return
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
      const path = [...(parent?.path ?? []), directory.name]
      const tree = await readCategories(rootVault.cards)
      setCategories(tree)
      setExpanded(current => new Set([...current, ...path.slice(0, -1).map((_, index) => categoryKey(path.slice(0, index + 1)))]))
      const scope = { ...rootVault, cards: directory }
      const result = await readCards(scope)
      setVault(scope)
      setCategory({ path, directory, children: [] })
      setProjectMode('board')
      setCards(result.cards)
      setUnreadable(result.unreadable)
      setCategoryForm(undefined)
      setNotice(undefined)
      setSidebarOpen(false)
      setView('project')
    } catch (error) {
      setCategoryForm({ parent, name, error: error instanceof Error && !(error instanceof DOMException)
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
      const tree = await readCategories(rootVault.cards)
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

  async function connect(reuse: boolean) {
    if (!supported || working) return
    setWorking(true)
    setNotice(undefined)
    try {
      const handle = reuse && folder ? folder : await window.showDirectoryPicker(permission)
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
        setNotice({ text: '저장 폴더를 연결했습니다.' })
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
    return { id: crypto.randomUUID(), title: '', status, createdAt: now, updatedAt: now, body: '', source: null, projectPath }
  }

  function create(status: Status = 'backlog') {
    begin(newCard(status))
  }

  function commit(card: Card) {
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
      if (existing && existing.status !== card.status) {
        setToast({ text: '업무를 ‘' + statusLabels[card.status] + '’ 상태로 변경했습니다.' })
      }
      setDraft(current => current?.card.id === card.id ? {
        ...current,
        card: { ...card, title: current.card.title, status: current.card.status },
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

  const projectName = category?.directory.name ?? '기본 프로젝트'
  const connectPanel = !vault && <section className="connect-panel">
    <div className="folder-icon"><FolderOpen size={24} /></div>
    <div><h2>저장 폴더</h2>
      <p>Mac의 <strong>문서(Documents)</strong>에 <strong>ProjectDesk</strong> 폴더를 만들고 선택하세요.</p>
      {!supported && <p role="alert">폴더 연결을 지원하는 데스크톱 Chrome에서 열어 주세요.</p>}
    </div>
    <button className="button primary" disabled={!supported || working} onClick={() => void connect(Boolean(folder))}>
      {folder ? '다시 연결' : '저장 폴더 연결'}
    </button>
  </section>

  return <div className="shell">
    <div className="toast-region" role="status" aria-atomic="true">
      {toast && <div className="toast"><Check size={16} aria-hidden="true" />{toast.text}</div>}
    </div>
    {sidebarOpen && <button className="mobile-scrim" aria-hidden="true" tabIndex={-1} onClick={() => setSidebarOpen(false)} />}
    <aside className={'sidebar' + (sidebarOpen ? ' sidebar-open' : '')} id="sidebar">
      <div className="brand"><span className="brand-icon"><LayoutPanelLeft size={17} /></span> ProjectDesk
        <button className="icon-button mobile-close" aria-label="사이드바 닫기" onClick={() => setSidebarOpen(false)}><X size={17} /></button>
      </div>
      <nav aria-label="작업공간">
        <button className={view === 'home' ? 'nav active' : 'nav'}
          aria-current={view === 'home' ? 'page' : undefined}
          disabled={working} onClick={() => navigate('home')}><House size={17} /> 홈</button>
        <div className="category-heading"><h2>프로젝트</h2>
          <button className="icon-button" aria-label="프로젝트 추가" title="프로젝트 추가"
            disabled={!rootVault || working} onClick={() => startCategory()}><Plus size={17} /></button>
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
        <div className="sidebar-folder" title={folder?.name}><span className={vault ? 'online' : ''} />{(vault && folder?.name) || connectionStatus}</div>
        <button className={view === 'settings' ? 'nav active' : 'nav'} aria-current={view === 'settings' ? 'page' : undefined} disabled={working} onClick={() => navigate('settings')}>
          <Settings size={18} /> 설정
        </button>
      </div>
    </aside>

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
      <div className={draft ? 'workspace document-workspace' : 'workspace'}>
        {draft && vault ? <section className="work-document" aria-label="업무 상세">
          <header className="document-toolbar">
            <button className="button quiet" disabled={saving || deleting || editorBusy} onClick={() => closeDraft()}>
              <ArrowLeft size={16} /> {projectMode === 'list' ? '업무 목록' : '보드'}
            </button>
            <div className="document-save">
              <span role="status" className={saveError ? 'save-error' : ''}>
                {deleting ? '삭제 중…' : saving ? '저장 중…' : saveError ? '저장 실패' : dirty ? '저장 대기 중' : saved ? '저장 완료' : draft.card.source ? '저장됨' : '자동 저장'}
              </span>
              {saveError && <button className="button small" disabled={saving || deleting || editorBusy} onClick={() => void save()}>다시 저장</button>}
              {draft.card.source !== null && <button className="button quiet small danger" disabled={saving || deleting || editorBusy}
                onClick={() => void removeWork()}>문서 삭제</button>}
            </div>
          </header>
          <article className="document-page" inert={deleting}>
            {saveError && <p className="notice error" role="alert">{saveError}</p>}
            {deleteError && <p className="notice error" role="alert">{deleteError}</p>}
            <input id="work-title" className="document-title" aria-label="업무 제목" value={draft.card.title} placeholder="제목 없음"
              onChange={event => {
                const title = event.target.value
                setDraft(current => current && { ...current, card: { ...current.card, title } })
              }} />
            <label className="document-status"><span>상태</span>
              <span className={'work-status ' + draft.card.status}><span className="status-dot" aria-hidden="true" />
                <select aria-label="상태" value={draft.card.status} onChange={event => {
                  const status = event.target.value as Status
                  setDraft(current => current && { ...current, card: { ...current.card, status } })
                }}>
                  {statuses.map(status => <option key={status} value={status}>{statusLabels[status]}</option>)}
                </select>
              </span>
            </label>
            <Suspense fallback={<p role="status">편집기 불러오는 중…</p>}>
              <DocumentBody key={draft.card.id} vault={vault} value={draft.text} relativeRoot={relativeRoot}
                onChange={text => setDraft(current => current ? { ...current, text } : current)} onBusy={setEditorBusy} />
            </Suspense>
          </article>
        </section> : view === 'home' ? <>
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
        </> : view === 'project' ? <>
          <div className="page-heading">
            <div className="project-heading">
              {category && projectEdit ? <input className="project-title-input" aria-label="프로젝트 이름"
                autoFocus readOnly={working} value={projectEdit.name}
                onFocus={event => event.currentTarget.select()}
                onChange={event => setProjectEdit({ name: event.target.value })}
                onBlur={() => { if (!projectEdit.error) void saveProjectName() }}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing) return
                  if (event.key === 'Escape' && !projectMutation.current) setProjectEdit(undefined)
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
            <button type="button" aria-pressed={projectMode === 'board'} onClick={() => { setCardMenu(undefined); setProjectMode('board') }}>
              <ChartNoAxesColumnDecreasing className="board-icon" size={16} /> 보드 보기
            </button>
            <button type="button" aria-pressed={projectMode === 'list'} onClick={() => { setCardMenu(undefined); setProjectMode('list') }}>
              <List size={16} /> 목록 보기
            </button>
          </div>
          {notice && <p role={notice.error ? 'alert' : 'status'} className={'notice' + (notice.error ? ' error' : '')}>{notice.text}</p>}
          {unreadable > 0 && <p className="notice" role="status">카드 형식과 일치하지 않거나 읽을 수 없는 파일 {unreadable}개가 있습니다.</p>}
          {projectMode === 'list' ? <WorkList cards={cards} onOpen={begin} working={working} /> : <div className="board">
            {statuses.map(status => {
              const laneCards = cards.filter(card => card.status === status)
              return <section className={'lane ' + status + (drop === status ? ' drop-target' : '')} key={status} aria-label={statusLabels[status]}
                onDragOver={event => {
                  if (!dragging || draft || working) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  setDrop(status)
                }} onDragLeave={event => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(undefined)
                }} onDrop={event => {
                  event.preventDefault()
                  setDragging('')
                  setDrop(undefined)
                  if (dragging) void move(dragging, status)
                }}>
                <div className="lane-heading"><span className="status-dot" aria-hidden="true" /><h2>{statusLabels[status]}</h2><span className="lane-count">{laneCards.length}</span>
                  <button className="icon-button" aria-label={statusLabels[status] + ' 업무 추가'} disabled={!vault || working} onClick={() => create(status)}><Plus size={17} /></button>
                </div>
                <div className="lane-content">
                  {!laneCards.length && <button className="empty-lane" disabled={!vault || working} onClick={() => create(status)}>
                    {vault ? <><Plus size={15} /> 업무 추가</> : '카드가 없습니다'}
                  </button>}
                  {laneCards.map(card => <article className={'card ' + card.status} key={card.id} draggable={!working && !draft} onDragStart={event => {
                    event.dataTransfer.setData('text/plain', card.id)
                    event.dataTransfer.effectAllowed = 'move'
                    setCardMenu(undefined)
                    setDragging(card.id)
                  }} onDragEnd={() => { setDragging(''); setDrop(undefined) }}>
                    <button type="button" className="card-status" title={statusLabels[card.status] + ' · 상태 변경'}
                      aria-label={card.title + ' 상태 변경'} aria-haspopup="menu" aria-expanded={cardMenu?.id === card.id}
                      disabled={working || !!draft} onClick={event => {
                        if (cardMenu?.id === card.id) {
                          setCardMenu(undefined)
                          return
                        }
                        const trigger = event.currentTarget
                        const rect = trigger.getBoundingClientRect()
                        setCardMenu({ id: card.id, status: card.status, trigger,
                          left: Math.max(8, Math.min(rect.left, window.innerWidth - 164)),
                          top: Math.max(8, rect.bottom + 185 > window.innerHeight ? rect.top - 184 : rect.bottom + 4) })
                      }}><span className="status-dot" aria-hidden="true" /></button>
                    <button type="button" className="card-open" onClick={() => begin(card)} disabled={working}>
                      <span><strong>{card.title}</strong>
                        <small>{card.workNumber && <span className="card-number">#{card.workNumber}</span>}{formatDate(card.updatedAt)}</small></span>
                      <GripVertical size={16} className="grip" aria-hidden="true" />
                    </button>
                  </article>)}
                </div>
              </section>
            })}
          </div>}
        </> : <>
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
        </>}
      </div>
    </main>

    {cardMenu && <div ref={cardMenuElement} className="card-status-menu" role="menu" aria-label="카드 상태"
      style={{ left: cardMenu.left, top: cardMenu.top }} onKeyDown={event => {
        if (event.key === 'Escape' || event.key === 'Tab') {
          if (event.key === 'Escape') event.preventDefault()
          cardMenu.trigger.focus()
          setCardMenu(undefined)
        } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault()
          const choices = Array.from(event.currentTarget.querySelectorAll('button'))
          const index = choices.indexOf(document.activeElement as HTMLButtonElement)
          const step = event.key === 'ArrowDown' ? 1 : -1
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1
            : (index + step + choices.length) % choices.length
          choices[next]?.focus()
        }
      }}>
      {statuses.map(status => <button type="button" role="menuitemradio" aria-checked={status === cardMenu.status}
        className={status} key={status} onClick={() => {
          setCardMenu(undefined)
          cardMenu.trigger.focus()
          void move(cardMenu.id, status)
        }}><span className="status-dot" aria-hidden="true" />{statusLabels[status]}</button>)}
    </div>}


  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
