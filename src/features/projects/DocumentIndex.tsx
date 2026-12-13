import { useEffect, useState, type RefObject } from 'react'
import { FileText, Folder, Plus, Search, Star } from 'lucide-react'
import type { Note } from './useStudio'

const day = new Intl.DateTimeFormat('ko-KR',{month:'short',day:'numeric'})
export function modified(value:string) {
  const date = new Date(value)
  if (isNaN(date.getTime())) return '—'
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString('ko-KR',{hour:'numeric',minute:'2-digit'})
  return date.getFullYear() === today.getFullYear() ? day.format(date) : date.toLocaleDateString('ko-KR')
}

type IndexProps = {
  notes:Note[]
  open:(id:string)=>void
  pin:(note:Note)=>void
  start:()=>void
}

export function DocumentIndex({notes,open,pin,start}:IndexProps) {
  const [query,setQuery] = useState('')
  const [filter,setFilter] = useState('전체')
  const [folder,setFolder] = useState<string>()
  const folders = [...new Set(notes.map(n => n.folder))].sort((a,b)=>a.localeCompare(b,'ko'))
  const term = query.trim().toLowerCase()
  const rows = notes.filter(n => (filter !== '즐겨찾기' || n.pinned) &&
    (folder === undefined || n.folder === folder) &&
    (!term || [n.title,n.folder,n.body].some(text => text.toLowerCase().includes(term))))
  if (filter === '최근 수정') rows.sort((a,b) => b.updated.localeCompare(a.updated))
  return <section className="note-index" aria-label="문서 목록">
    <div className="dev-line">
      <h2>문서</h2>
      <button className="button primary" onClick={start}><Plus size={15}/>새 문서</button>
    </div>
    <div className="note-filters">
      {['전체','즐겨찾기','최근 수정'].map(name => <button key={name} aria-pressed={filter === name}
        onClick={() => setFilter(name)}>{name}{name !== '최근 수정' && <small>{name === '전체' ? notes.length : notes.filter(n => n.pinned).length}</small>}</button>)}
      <label><Search size={15}/><input type="search" aria-label="문서 검색" placeholder="제목 또는 본문 검색" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    </div>
    {!!folders.length && <div className="note-folders">{folders.map(f =>
      <button key={f} aria-pressed={folder === f} onClick={() => setFolder(folder === f ? undefined : f)}>
        <Folder size={15}/><span>{f || '분류 없음'}</span>
      </button>)}</div>}
    <div className="note-columns" aria-hidden="true"><span>문서명</span><span>폴더</span><span>수정일</span></div>
    {rows.map(n => <div key={n.id} className="note-entry">
      <button className="icon-button" aria-label={(n.title || '제목 없음')+' 고정'} aria-pressed={n.pinned} onClick={()=>pin(n)}>
        <Star size={15} fill={n.pinned ? 'currentColor' : 'none'}/>
      </button>
      <button className="note-columns" onClick={()=>open(n.id)}>
        <span><FileText size={16}/>{n.title.trim() || '제목 없음'}</span>
        <span>{n.folder || '분류 없음'}</span>
        <time dateTime={n.updated} title={new Date(n.updated).toLocaleString('ko-KR')}>{modified(n.updated)}</time>
      </button>
    </div>)}
    {!rows.length && <div className="note-empty">
      {!notes.length ? '새 문서를 눌러 빈 문서나 템플릿으로 시작하세요.' : <>
        조건에 맞는 문서가 없습니다.
        <button className="button quiet" onClick={()=>{setFolder(undefined);setFilter('전체');setQuery('')}}>필터 초기화</button>
      </>}
    </div>}
  </section>
}

export function DocumentOutline({body}:{body:RefObject<HTMLDivElement|null>}) {
  const [headings,setHeadings] = useState<HTMLElement[]>([])
  const [active,setActive] = useState(0)
  useEffect(() => {
    const root = body.current
    if (!root) return
    const refresh = () => {
      setHeadings(Array.from(root.querySelectorAll<HTMLElement>('.rich-editor :is(h1,h2,h3,h4,h5,h6)')))
    }
    const observer = new MutationObserver(changes => {
      if (changes.some(change => change.type === 'childList' ||
        change.target.parentElement?.closest('h1,h2,h3,h4,h5,h6'))) refresh()
    })
    observer.observe(root,{childList:true,subtree:true,characterData:true})
    refresh()
    return () => observer.disconnect()
  },[body])
  useEffect(() => {
    if (!headings.length) return
    function track() {
      const next = headings.findIndex(el => el.getBoundingClientRect().top > innerHeight * .33)
      setActive(next < 0 ? headings.length-1 : Math.max(0,next-1))
    }
    track()
    window.addEventListener('scroll',track,true)
    window.addEventListener('resize',track)
    return () => {
      window.removeEventListener('scroll',track,true)
      window.removeEventListener('resize',track)
    }
  },[headings])
  if (!headings.length) return null
  return <nav className="note-outline" aria-label="목차">
    {headings.map((el,i) => <button key={i} aria-current={active === i} aria-label={el.textContent || '제목 없음'}
      onClick={()=>el.scrollIntoView({block:'start'})}>
      <span style={{paddingLeft:(Number(el.tagName[1])-1)*8}}>{el.textContent || '제목 없음'}</span>
    </button>)}
  </nav>
}
