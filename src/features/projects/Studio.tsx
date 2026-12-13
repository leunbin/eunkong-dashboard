import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Maximize2, Minimize2, Ellipsis, Link2, BookOpen, Columns3, FileText, Flag, LayoutDashboard, Plus, Search, Star, Trash2, X, ChevronLeft, Folder, Check, ChevronDown } from 'lucide-react'
import { statusLabels, type Card, type Vault } from '../../storage/types'
import type { Entry, Note, StudioModel } from './useStudio'
import { DocumentIndex, DocumentOutline, modified } from './DocumentIndex'
import '../../styles/studio.css'

const Editor = lazy(() => import('../editor/DocumentBody').then(m => ({default:m.DocumentBody})))
const NotePreview = lazy(() => import('./NotePreview'))
const templates = [
  ['프로젝트 기획서','기획','배경과 목표','주요 사용자','핵심 기능','성공 기준'],
  ['API 명세서','설계','경로와 HTTP 메서드','인증 및 권한','요청 파라미터','응답 예시','오류 코드'],
  ['개발 계획','개발','출시 범위','작업 순서','일정과 의존성','검증 계획'],
  ['요구사항 정의서','기획','사용자 시나리오','필수 기능','예외 상황','인수 조건'],
  ['화면 설계서','기획','진입 경로','화면 구성','사용자 흐름','빈 화면과 오류'],
  ['시스템 아키텍처','설계','기술 스택','구성 요소','데이터 흐름'],
  ['데이터베이스 설계','설계','엔티티와 관계','필드와 제약 조건','인덱스'],
  ['기술 결정 기록','개발','상황','검토한 대안','결정과 근거','영향'],
  ['트러블슈팅','개발','증상','재현 방법','원인','해결 및 검증'],
  ['배포 가이드','운영','환경 설정','배포 순서','검증','롤백'],
  ['변경 이력','운영','버전과 날짜','추가','변경','수정'],
]
const tabs = ['개요','업무','문서','로드맵']
const icons = [LayoutDashboard,Columns3,BookOpen,Flag]
const label = (item: Entry) => item.title.trim() || '제목 없음'
const now = () => new Date().toISOString()
const linked = (entry: Entry,cards:Card[]) => cards.filter(c => entry.tasks.includes(c.id))

function Progress({cards}:{cards:Card[]}) {
  const done = cards.filter(c => c.status === 'done').length
  const percent = cards.length ? Math.round(100*done/cards.length) : 0
  return <div className="dev-progress">
    <div className="dev-line"><span>{done} / {cards.length}개 업무 완료</span><strong>{percent}%</strong></div>
    <progress max="100" value={percent} aria-label="완료율"/>
  </div>
}

type Tasks = { cards:Card[]; begin:(card:Card)=>void }
function CardRow({card,begin}:{card:Card;begin:Tasks['begin']}) {
  return <button className="dev-row" onClick={() => begin(card)}>
    <span>{card.workNumber && '#'+card.workNumber+' '}{card.title}</span>
    <small data-status={card.status}>{statusLabels[card.status]}</small>
  </button>
}

function FolderPicker({note,notes,move}:{note:Note;notes:Note[];move:(folder:string)=>void}) {
  const picker = useRef<HTMLDivElement>(null)
  const [draft,setDraft] = useState('')
  const folders = [...new Set(['','기획','설계','개발','운영',...notes.map(n => n.folder)])]
  function choose(folder:string) {
    if (folder !== note.folder) move(folder)
    picker.current?.hidePopover()
  }
  return <>
    <button className="dev-folder" aria-label="문서 폴더" aria-haspopup="dialog" popoverTarget="note-folders"
      title={(note.folder || '분류 없음')+' · 폴더 변경'}>
      <span>{note.folder || '분류 없음'}</span><ChevronDown size={13}/>
    </button>
    <div ref={picker} id="note-folders" popover="auto" role="dialog" className="dev-folder-menu" aria-label="폴더 선택"
      onToggle={e => { if (e.newState === 'closed') setDraft('') }}>
      <div className="dev-choices">
        {folders.map(folder => <button className="dev-row" key={folder} aria-current={note.folder === folder}
          onClick={() => choose(folder)}>
          <Folder size={16}/><span>{folder || '분류 없음'}</span>{note.folder === folder && <Check size={16}/>}
        </button>)}
      </div>
      <form className="dev-new-folder" onSubmit={event => {
        event.preventDefault()
        if (draft.trim()) choose(draft.trim())
      }}>
        <input className="dev-input" aria-label="새 폴더 이름" placeholder="새 폴더 이름" value={draft} onChange={e => setDraft(e.target.value)}/>
        <button className="button small primary" disabled={!draft.trim()}>{folders.includes(draft.trim()) && draft.trim() ? '이동' : '만들고 이동'}</button>
      </form>
    </div>
  </>
}

function Links({entry,cards,begin,change}:Tasks & {entry:Entry; change:(tasks:string[])=>void}) {
  const [query,setQuery] = useState<string>()
  const trigger = useRef<HTMLButtonElement>(null)
  const available = cards.filter(c => !entry.tasks.includes(c.id))
  const matches = available.filter(c => (c.title+' #'+(c.workNumber ?? '')).toLowerCase().includes(query?.trim().toLowerCase() ?? ''))
  function close() {
    setQuery(undefined)
    trigger.current?.focus()
  }
  return <div className="dev-links">
    <div className="dev-line"><b>연결된 업무 · {linked(entry,cards).length}</b>
      <button className="button small" ref={trigger} aria-expanded={query !== undefined}
        onClick={() => query === undefined ? setQuery('') : close()}>
        {query === undefined ? <><Plus size={14}/>업무 연결</> : <><X size={14}/>닫기</>}
      </button>
    </div>
    {query !== undefined && <div className="dev-task-picker" onKeyDown={event => {
      if (event.key === 'Escape' && !event.nativeEvent.isComposing) close()
    }}>
      {available.length > 0 && <label><Search size={15}/>
        <input type="search" autoFocus aria-label="연결할 업무 검색" placeholder="업무 제목 또는 번호 검색"
          value={query} onChange={event => setQuery(event.target.value)}/>
      </label>}
      <div className="dev-task-results">
        {matches.map(card => <button key={card.id} className="dev-row" title={card.title} onClick={() => {
          change([...entry.tasks,card.id])
          close()
        }}>
          <Plus size={14}/><span>{card.workNumber && '#'+card.workNumber+' '}{card.title}</span>
          <small data-status={card.status}>{statusLabels[card.status]}</small>
        </button>)}
        {!matches.length && <p role="status">{!cards.length ? '새 업무를 먼저 만들어 주세요.' :
          available.length ? '일치하는 업무가 없습니다.' : '모든 업무가 연결되어 있습니다.'}</p>}
      </div>
    </div>}
    {linked(entry,cards).map(c => <div className="dev-line" key={c.id}>
      <CardRow card={c} begin={begin}/>
      <button className="icon-button" aria-label={c.title+' 연결 해제'} onClick={() => change(entry.tasks.filter(id => id !== c.id))}><X size={14}/></button>
    </div>)}
  </div>
}

export function RelatedNotes({model,card}:{model:StudioModel;card:Card}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [selected,setSelected] = useState<Note>()
  const notes = model.data.notes.filter(n => n.tasks.includes(card.id))
  if (!notes.length) return null
  return <div className="dev-related">관련 문서
    {notes.map(n => <button key={n.id} className="button small" onClick={() => {
      setSelected(n)
      dialog.current?.showModal()
    }}><FileText size={14}/>{label(n)}</button>)}
    <dialog ref={dialog} className="dev-preview" aria-label="관련 문서 미리보기">
      <div className="dev-line"><h2>{selected && label(selected)}</h2>
        <button className="icon-button" aria-label="미리보기 닫기" onClick={() => dialog.current?.close()}><X size={16}/></button>
      </div>
      {selected && <Suspense fallback="문서 불러오는 중…"><NotePreview body={selected.body}/></Suspense>}
    </dialog>
  </div>
}

type Props = Tasks & {
  repo?:string; model:StudioModel; vault?:Vault; path:string[]; children:ReactNode
  fromNote:(id:string,title:string)=>void
}

export function Studio({repo,model,vault,path,children,cards,begin,fromNote}:Props) {
  const key = 'studio/'+path.join('/')
  const [tab,setTab] = useState(() => sessionStorage.getItem(key) || '개요')
  const [id,setId] = useState(() => sessionStorage.getItem(key+':note'))
  const [query,setQuery] = useState('')
  const [focus,setFocus] = useState(false)
  const [width,setWidth] = useState(() => localStorage.getItem('studio-width') || '넓게')
  const newNote = useRef<HTMLDialogElement>(null)
  const more = useRef<HTMLDetailsElement>(null)
  const [copied,setCopied] = useState(false)
  const [busy,setBusy] = useState(false)
  const [editingStage,setEditingStage] = useState<string>()
  const [roadSearch,setRoadSearch] = useState('')
  const [name,setName] = useState('')
  const search = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const {data,update} = model
  const {notes,milestones} = data
  const note = notes.find(n => n.id === id)
  const recent = [...notes].sort((a,b) => Number(b.pinned)-Number(a.pinned) || b.updated.localeCompare(a.updated))
  const matches = (text:string) => text.toLowerCase().includes(query.trim().toLowerCase())
  const results = recent.filter(n => matches([n.folder,n.title,n.body].join(' ')))
  const activity = [
    ...notes.map(n => ({title:label(n),time:n.updated,kind:'문서',run:()=>open(n.id)})),
    ...cards.map(c => ({title:c.title,time:c.updatedAt,kind:statusLabels[c.status],run:()=>begin(c)}))
  ].sort((a,b)=>b.time.localeCompare(a.time)).slice(0,5)
  const urls = new Set((data.links || '').split(/\s+/).filter(url => /^https?:\/\//i.test(url) && URL.canParse(url)))
  if (repo) urls.add('https://github.com/'+repo)
  const term = roadSearch.trim().toLowerCase()
  const stages = milestones.map((stage,index) => ({stage,index})).filter(({stage}) =>
    stage.id === editingStage || label(stage).toLowerCase().includes(term) ||
    linked(stage,cards).some(card => card.title.toLowerCase().includes(term)))
  const active = milestones.find(m => !linked(m,cards).length || linked(m,cards).some(c => c.status !== 'done'))
  const sorted = [...cards].sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))
  const ongoing = sorted.filter(c => c.status === 'doing' || c.status === 'blocked')

  function go(next:string) {
    sessionStorage.setItem(key,next)
    setTab(next)
    setQuery('')
  }
  function open(next='') {
    newNote.current?.close()
    setCopied(false)
    setId(next)
    sessionStorage.setItem(key+':note',next)
    go('문서')
    if (!next) setFocus(false)
  }
  function create([title='',folder='',...sections]:string[]=[]) {
    const item:Note = {id:crypto.randomUUID(),title,folder,updated:now(),pinned:false,tasks:[],
      body:sections.map(section => '## '+section+'\n\n').join('')}
    update({notes:[item,...notes]})
    open(item.id)
  }
  function edit(patch:Partial<Note>) {
    update({notes:notes.map(n => n.id === id ? {...n,...patch,updated:now()} : n)})
  }
  function editStage(stage:Entry,patch:Partial<Entry>) {
    update({milestones:milestones.map(m => m.id === stage.id ? {...m,...patch} : m)})
  }
  function find() {
    setQuery('')
    search.current?.showModal()
  }
  useEffect(() => {
    function navigate(event:Event) {
      if ((event as CustomEvent).detail === key) open(sessionStorage.getItem(key+':note') || '')
    }
    window.addEventListener('studio-note',navigate)
    return () => window.removeEventListener('studio-note',navigate)
  },[key])
  useEffect(() => {
    function shortcut(e:KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing &&
          !document.querySelector('dialog[open], :popover-open')) {
        if (more.current?.open) more.current.open = false
        else setFocus(false)
      }
      if (data.enabled && !busy && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        find()
      }
    }
    window.addEventListener('keydown',shortcut)
    return () => window.removeEventListener('keydown',shortcut)
  },[data.enabled,busy])

  if (!data.enabled || !vault) return children
  const noteRow = (n:Note) => <button className="dev-row" key={n.id} aria-current={n === note && tab === '문서'} disabled={busy}
    onClick={() => {search.current?.close();open(n.id)}}>
    {n.pinned ? <Star size={15} fill="currentColor"/> : <FileText size={15}/>}<span>{label(n)}</span>
  </button>
  return <>
    <div className="project-views dev-tabs" aria-label="개발 프로젝트">
      {tabs.map((t,i) => {
        const Icon = icons[i]
        return <button key={t} disabled={busy} aria-pressed={tab === t} onClick={() => go(t)}><Icon size={16}/>{t}</button>
      })}
      <small role="status">{busy ? '첨부 중…' : model.state}</small>
      <button disabled={busy} onClick={find} aria-label="프로젝트 검색"><Search size={16}/><kbd>⌘ K</kbd></button>
    </div>
    <dialog className="dev-chooser" ref={newNote} aria-label="새 문서" closedby="any">
      <div className="dev-line"><h2>새 문서</h2>
        <button className="icon-button" aria-label="닫기" onClick={()=>newNote.current?.close()}><X size={16}/></button>
      </div>
      <div className="dev-choices dev-templates">
        <button className="dev-row" onClick={()=>create()}><Plus size={16}/><span>빈 문서</span></button>
        {templates.map(t => <button className="dev-row" key={t[0]} onClick={()=>create(t)}>
          <FileText size={15}/><span>{t[0]}</span><small>{t[1]}</small>
        </button>)}
      </div>
    </dialog>
    <dialog className="dev-search" ref={search} onClose={() => setQuery('')} aria-label="프로젝트 검색">
      <div className="dev-line">
        <input className="dev-input" autoFocus value={query} placeholder="업무 및 문서 검색" onChange={e => setQuery(e.target.value)}/>
        <button className="icon-button" aria-label="검색 닫기" onClick={() => search.current?.close()}><X size={16}/></button>
      </div>
      <h3>문서</h3>{results.map(noteRow)}
      <h3>업무</h3>{sorted.filter(c => matches(c.title+' '+c.body)).map(c => <CardRow key={c.id} card={c} begin={begin}/>)}
      {!results.length && !sorted.some(c => matches(c.title+' '+c.body)) && <p>검색 결과가 없습니다.</p>}
    </dialog>
    {tab === '업무' ? <div className="dev-board">{children}</div> : <div className="dev">
      {tab === '개요' && <>
        <input className="dev-description" aria-label="프로젝트 소개" placeholder="프로젝트 목표를 한 줄로 적어 보세요" value={data.description} onChange={e => update({description:e.target.value})}/>
        <div className="dev-tools">
          {[...urls].map(url => <a key={url} className="button" target="_blank" rel="noreferrer" href={url} title={url}>{new URL(url).hostname} ↗</a>)}
          <details className="dev-url"><summary>프로젝트 링크 편집</summary>
            <textarea className="dev-input" aria-label="프로젝트 링크" placeholder="https://로 시작하는 주소를 한 줄에 하나씩 입력하세요" value={data.links || ''} onChange={e => update({links:e.target.value})}/>
          </details>
        </div>
        <section className="dev-panel dev-hero">
          <div className="dev-line"><b><Flag size={16}/> {active ? '현재 마일스톤' : '전체 진행률'}</b>
            <button className="button quiet" onClick={() => go('로드맵')}>로드맵 보기 →</button></div>
          {active && <h2>{label(active)}</h2>}
          <Progress cards={active ? linked(active,cards) : cards}/>
        </section>
        <div className="dev-grid">
          <section className="dev-panel">
            <div className="dev-line"><h2>{ongoing.length ? '이어서 작업하기' : '최근 업무'}</h2><button className="button quiet" onClick={() => go('업무')}>전체 보기 →</button></div>
            {(ongoing.length ? ongoing : sorted).slice(0,5).map(c => <CardRow key={c.id} card={c} begin={begin}/>)}
            {!cards.length && <p>새 업무를 만들면 여기에서 바로 이어갈 수 있어요.</p>}
          </section>
          <section className="dev-panel">
            <div className="dev-line"><h2>주요 문서</h2><button className="button quiet" onClick={() => newNote.current?.showModal()}><Plus size={14}/>새 문서</button></div>
            {recent.slice(0,5).map(noteRow)}
            {!notes.length && templates.slice(0,3).map(t => <button className="dev-row" key={t[0]} onClick={() => create(t)}><FileText size={16}/><span>{t[0]}</span><small>템플릿</small></button>)}
          </section>
        </div>
        {activity.length > 0 && <section className="dev-panel dev-activity"><h2>최근 활동</h2>
          {activity.map((a,i) => <button key={i} className="dev-row" onClick={a.run}><small>{a.kind}</small>
            <span>{a.title}</span><time>{new Date(a.time).toLocaleDateString('ko-KR')}</time></button>)}
        </section>}
      </>}
      {tab === '로드맵' && <div className="dev-road">
        <div className="dev-road-tools">
          <label className="dev-road-search">
            <Search size={16} aria-hidden="true"/>
            <input type="search" aria-label="로드맵 검색" placeholder="마일스톤 또는 연결된 업무 검색"
              value={roadSearch} onChange={e => setRoadSearch(e.target.value)}/>
          </label>
          <form className="dev-line" onSubmit={e => {
            e.preventDefault()
            if (!name.trim()) return
            update({milestones:[...milestones,{title:name.trim(),id:crypto.randomUUID(),tasks:[]}]})
            setName('')
            setRoadSearch('')
          }}>
            <input className="dev-input" aria-label="마일스톤 이름" value={name} onChange={e => setName(e.target.value)} placeholder="예) v1.0 첫 출시"/>
            <button className="button primary" disabled={!name.trim()}><Plus size={15}/>마일스톤 추가</button>
          </form>
        </div>
        {!milestones.length && <p>출시 목표를 추가하고 업무를 연결하면 진행률이 자동으로 계산됩니다.</p>}
        {!!milestones.length && !stages.length && <p role="status">검색 결과가 없습니다.</p>}
        <div className="dev-stages">
          {stages.map(({stage:m,index:i}) => <section className="dev-panel dev-stage" key={m.id}>
            <div className="dev-stage-heading"><b><Flag size={14}/>{String(i+1).padStart(2,'0')}</b>
              <input className="dev-description" aria-label="마일스톤 제목" value={m.title}
                onFocus={() => setEditingStage(m.id)} onBlur={() => setEditingStage(undefined)}
                onChange={e => editStage(m,{title:e.target.value})}/>
              <button className="icon-button" aria-label="마일스톤 삭제" onClick={() => {
                if (confirm(label(m)+' 마일스톤을 삭제할까요? 연결된 업무는 유지됩니다.')) update({milestones:milestones.filter(item => item !== m)})
              }}><Trash2 size={15}/></button>
            </div>
            <Progress cards={linked(m,cards)}/>
            <Links entry={m} cards={cards} begin={begin} change={tasks => editStage(m,{tasks})}/>
          </section>)}
        </div>
      </div>}
      {tab === '문서' && <div className={'dev-library'+(note ? ' editing' : '')+(note && focus ? ' focused' : '')}>
        {!note ? <DocumentIndex notes={recent} open={open} start={()=>newNote.current?.showModal()}
          pin={item=>update({notes:notes.map(n=>n === item ? {...n,pinned:!n.pinned} : n)})}/>
        : <section className="dev-paper" data-width={width} key={note.id}>
          <div className="dev-tools dev-note-bar">
            <button className="note-back" aria-label="문서 목록으로" disabled={busy} onClick={()=>open()}><ChevronLeft size={16}/>문서</button>
            <span aria-hidden="true">/</span>
            <FolderPicker note={note} notes={notes} move={folder => edit({folder})}/>
            <span className="dev-crumb dev-note-name">/ {label(note)}</span>
            {focus && <small role="status">{busy ? '첨부 중…' : model.state}</small>}
            <button className="icon-button" title="문서 고정" aria-label="문서 고정" aria-pressed={note.pinned} onClick={() => edit({pinned:!note.pinned})}><Star size={16} fill={note.pinned?'currentColor':'none'}/></button>
            <button className="icon-button" title={focus ? '집중 모드 종료 (Esc)' : '집중 모드'} aria-label="집중 모드" aria-pressed={focus} onClick={() => setFocus(!focus)}>
              {focus ? <Minimize2 size={17}/> : <Maximize2 size={17}/>}
            </button>
            <details className="dev-more" ref={more} onBlur={e => {
              if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false
            }}>
              <summary className="icon-button" aria-label="문서 옵션" onClick={() => setCopied(false)}><Ellipsis size={18}/></summary>
              <div>
                <small>본문 너비</small>
                <div className="dev-width">{['기본','넓게','전체 너비'].map(w =>
                  <button key={w} aria-pressed={width === w} onClick={() => {
                    setWidth(w)
                    localStorage.setItem('studio-width',w)
                  }}>{w}</button>)}</div>
                <button disabled={busy} onMouseDown={e => e.preventDefault()} onClick={() => {
                  const selection = window.getSelection()
                  const title = selection && body.current?.contains(selection.anchorNode) ? selection.toString().trim().slice(0,150) : ''
                  setFocus(false)
                  fromNote(note.id,title)
                }}><Plus size={15}/>업무로 만들기</button>
                <button onClick={async () => {
                  const url = new URL(location.href)
                  url.hash = '/프로젝트문서/'+[...path,note.id].map(encodeURIComponent).join('/')
                  try { await navigator.clipboard.writeText(url.href); setCopied(true) }
                  catch { prompt('문서 링크를 복사하세요.',url.href) }
                }}><Link2 size={15}/>{copied ? '링크 복사됨' : '링크 복사'}</button>
                <button aria-label="프로젝트 문서 삭제" disabled={busy} onClick={() => {
                  if (confirm(label(note)+' 문서를 삭제할까요? 연결된 업무는 유지됩니다.')) {
                    update({notes:notes.filter(n => n !== note)})
                    open()
                  }
                }}><Trash2 size={15}/>문서 삭제</button>
              </div>
            </details>
          </div>
          <input className="document-title" aria-label="문서 제목" autoFocus={!note.title} placeholder="제목 없음" value={note.title} onChange={e => edit({title:e.target.value})}/>
          <details className="note-meta">
            <summary><time dateTime={note.updated} title={new Date(note.updated).toLocaleString('ko-KR')}>{modified(note.updated)} 수정</time>
              <span>연결된 업무 {linked(note,cards).length}개</span><ChevronDown size={14}/>
            </summary>
            <Links entry={note} cards={cards} begin={card => { setFocus(false); begin(card) }} change={tasks => edit({tasks})}/>
          </details>
          <DocumentOutline body={body}/>
          <div ref={body}><Suspense fallback="편집기 불러오는 중…">
            <Editor floatingFormat mentions={[
              ...notes.filter(n => n.id !== note.id).map(n => ({name:'문서 · '+label(n),href:'#project-note-'+n.id})),
              ...cards.map(c => ({name:'업무 · '+c.title,href:'#project-task-'+c.id})),
            ]} onMention={href => {
              const target = notes.find(n => href === '#project-note-'+n.id)
              const task = cards.find(c => href === '#project-task-'+c.id)
              if (target) open(target.id)
              else if (task) { setFocus(false); begin(task) }
              else alert('연결된 항목을 찾을 수 없습니다.')
            }} vault={vault} relativeRoot={'../'.repeat(path.length+1)} value={note.body} onChange={body => edit({body})} onBusy={setBusy}/>
          </Suspense></div>
        </section>}
      </div>}
    </div>}
  </>
}
