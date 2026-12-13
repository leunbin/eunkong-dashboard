import { useEffect, useState, type ReactNode } from 'react'
import { RotateCcw, Archive, Circle, CircleCheck, CircleDashed, CirclePause, Folder, Plus, Search, FolderPlus, ChevronDown, ChevronRight } from 'lucide-react'
import { draftPath } from '../../app/documentRoute'
import { readCards, readWork } from '../../storage/cards'
import { statuses, statusLabels, type Status } from '../../storage/types'
import { projectFolders } from './readProject'
import { formatDate } from '../work/formatDate'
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
  return <div className="dashboard">
    <div className="page-heading">
      <div className="dash-title"><h1>홈</h1><p>{new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })}</p></div>
      {rootVault && <button className="button" disabled={working} onClick={() => {
        setSidebarOpen(true)
        startCategory()
      }}><FolderPlus size={16} /> 새 프로젝트</button>}
    </div>
    {connectPanel}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={'notice' + (notice.error ? ' error' : '')}>{notice.text}</p>}
    {rootVault && <Overview root={rootVault} categories={categories} working={working} openProject={openProject} />}
  </div>
}

const icons = { backlog: Archive, todo: Circle, doing: CircleDashed, blocked: CirclePause, done: CircleCheck }

async function summarize(root: Vault, categories: Category[], signal: AbortSignal) {
  const old = await readWork(root)
  let unreadable = old.unreadable
  const projects = []
  for (const category of projectFolders(categories)) {
    signal.throwIfAborted()
    const local = await readCards({ ...root, cards: category.directory })
    unreadable += local.unreadable
    const key = categoryKey(category.path)
    const name = category.path.join(' / ')
    const cards = [...local.cards, ...old.cards.filter(card => categoryKey(card.projectPath ?? []) === key)]
    const tasks = cards.map(card => ({
      title: card.title || '제목 없음', status: card.status, updated: card.updatedAt,
      number: card.workNumber, href: draftPath(card, category), name,
    }))
    projects.push({ key, category, name, tasks, done: tasks.filter(task => task.status === 'done').length })
  }
  return { projects, unreadable }
}

function Overview({ root, categories, working, openProject }: Pick<Props, 'categories' | 'working' | 'openProject'> & { root: Vault }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof summarize>>>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [scope, setScope] = useState<string>()
  const [order, setOrder] = useState('최근 수정순')
  const [filter, setFilter] = useState<Status>()
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(10)

  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    setData(undefined)
    summarize(root, categories, controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result)
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [root, categories, retry])

  if (failed) return <p role="alert">업무를 불러오지 못했어요. <button className="button" onClick={() => setRetry(retry + 1)}>다시 시도</button></p>
  if (!data) return <p role="status">프로젝트를 불러오는 중…</p>
  const { projects, unreadable } = data
  if (!projects.length) return <p className="dash-empty">새 프로젝트를 만들어 업무를 시작하세요.</p>
  function startTask(category: Category) {
    location.hash = '#/업무/new/' + category.path.map(encodeURIComponent).join('/')
  }
  const selected = projects.find(project => project.key === scope)
  const tasks = selected ? selected.tasks : projects.flatMap(project => project.tasks)
  const matches = tasks.filter(task => (!filter || task.status === filter) &&
    [task.title, task.name, task.number ? '#' + task.number : ''].some(value => value.toLowerCase().includes(query.trim().toLowerCase())))
    .sort((a, b) => {
      if (order === '제목순') return a.title.localeCompare(b.title, 'ko', { numeric: true })
      if (order === '프로젝트순' && a.name !== b.name) return a.name.localeCompare(b.name, 'ko')
      return Date.parse(b.updated) - Date.parse(a.updated)
    })

  return <>
    {!!unreadable && <p className="notice error" role="alert">읽을 수 없는 파일 {unreadable}개를 제외했어요.</p>}
    <div className="dash-tools">
      <div className="dash-scope">
        <select aria-label="프로젝트 선택" value={selected?.key ?? '/'} onChange={event => {
          setScope(event.target.value)
          setLimit(10)
        }}>
          <option value="/">전체 프로젝트</option>
          {projects.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}
        </select>
        {(filter || query || selected) && <button className="button quiet dash-reset" aria-label="필터 초기화" title="필터 초기화" onClick={() => {
          setScope(undefined)
          setFilter(undefined)
          setQuery('')
          setLimit(10)
        }}><RotateCcw size={15}/><span>필터 초기화</span></button>}
      </div>
      {selected || projects.length === 1
        ? <button className="button primary" disabled={working}
            onClick={() => startTask((selected ?? projects[0]).category)}>
            <Plus size={16}/> 새 업무
          </button>
        : <span className="new-task-picker">
            <Plus size={16} aria-hidden="true" />
            <select className="button primary" aria-label="새 업무를 추가할 프로젝트" disabled={working}
              value="" onChange={event => {
                const target = projects.find(p => p.key === event.target.value)
                if (target) startTask(target.category)
              }}>
              <option disabled hidden value="">새 업무</option>
              {projects.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </span>}
    </div>
    <div className="dash-stats" role="group" aria-label="업무 상태 필터">
      {statuses.map(status => {
        const Icon = icons[status]
        return <button key={status} data-state={status} aria-pressed={filter === status}
          onClick={() => { setFilter(filter === status ? undefined : status); setLimit(10) }}>
          <span><Icon size={15} aria-hidden="true"/>{statusLabels[status]}</span>
          <strong>{tasks.filter(task => task.status === status).length}</strong>
        </button>
      })}
    </div>
    <div className="dash-grid">
      <section>
        <header><h2>{filter ? statusLabels[filter] : '전체 업무'} <small>{matches.length}</small></h2>
          <select aria-label="업무 정렬" value={order} onChange={e => setOrder(e.target.value)}>
            <option>최근 수정순</option><option>프로젝트순</option><option>제목순</option>
          </select></header>
        <label className="dash-search"><Search size={16}/><input type="search" aria-label="업무 검색"
          placeholder="업무 제목, 번호, 프로젝트 검색" value={query} onChange={event => { setQuery(event.target.value); setLimit(10) }}/></label>
        {matches.slice(0, limit).map(task => <a key={task.href} className="dash-row" href={task.href}>
          <div><strong>{task.title}</strong><small>{task.number && '#' + task.number + ' · '}{task.name}</small></div>
          <span data-state={task.status}>{statusLabels[task.status]}</span>
          <time dateTime={task.updated} title={task.updated}>{formatDate(task.updated)}</time>
        </a>)}
        {!matches.length && <p className="dash-empty">{!tasks.length ? '새 업무를 추가해 프로젝트를 시작하세요.' : '조건에 맞는 업무가 없어요.'}</p>}
        {matches.length > limit && <button className="button quiet" onClick={() => setLimit(limit + 10)}>더 보기 ({matches.length - limit})</button>}
      </section>
      <section>
        <header><h2>프로젝트 진행률</h2><span>완료 / 전체</span></header>
        {projects.map(p => <button key={p.key} className="dash-row" disabled={working} onClick={() => void openProject(p.category)}>
          <Folder size={17}/><div><strong>{p.name}</strong>
            <progress aria-label={p.name + ' 완료 업무'} value={p.done} max={p.tasks.length || 1}/>
          </div><small>{p.done} / {p.tasks.length}</small><ChevronRight size={15}/>
        </button>)}
      </section>
    </div>
  </>
}
