import { GripVertical, Plus } from 'lucide-react'
import { statuses, statusLabels, type Card, type Status, type Vault } from '../../storage/types'
import { localDay } from '../../storage/dates'

export type CardMenu = { id: string; status: Status; left: number; top: number; trigger: HTMLButtonElement }

type Props = {
  cards: Card[]
  drop: Status | undefined
  dragging: string
  hasDraft: boolean
  working: boolean
  setDrop: (status?: Status) => void
  setDragging: (id: string) => void
  move: (id: string, status: Status) => Promise<void>
  vault: Vault | undefined
  create: (status: Status) => void
  cardMenu: CardMenu | undefined
  setCardMenu: (menu?: CardMenu) => void
  begin: (card: Card) => void
}

export function WorkBoard({
  cards, drop, dragging, hasDraft, working, setDrop, setDragging, move, vault, create,
  cardMenu, setCardMenu, begin,
}: Props) {
  return <div className="board">
    {statuses.map(status => {
      const laneCards = cards.filter(card => card.status === status)
      return <section className={'lane ' + status + (drop === status ? ' drop-target' : '')} key={status} aria-label={statusLabels[status]}
        onDragOver={event => {
          if (!dragging || hasDraft || working) return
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
          {laneCards.map(card => <article className={'card ' + card.status} key={card.id} draggable={!working && !hasDraft} onDragStart={event => {
            event.dataTransfer.setData('text/plain', card.id)
            event.dataTransfer.effectAllowed = 'move'
            setCardMenu(undefined)
            setDragging(card.id)
          }} onDragEnd={() => { setDragging(''); setDrop(undefined) }}>
            <button type="button" className="card-status" title={statusLabels[card.status] + ' · 상태 변경'}
              aria-label={card.title + ' 상태 변경'} aria-haspopup="menu" aria-expanded={cardMenu?.id === card.id}
              disabled={working || hasDraft} onClick={event => {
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
                <small>
                  {card.workNumber && <span className="card-number">#{card.workNumber}</span>}
                  {card.dueDate && <time dateTime={card.dueDate} title={card.dueDate}
                    className={card.status !== 'done' && card.dueDate < localDay() ? 'late-date' : ''}>
                    마감 {card.dueDate.slice(5).replace('-', '/')}
                  </time>}
                </small>
                <small><time dateTime={card.startDate} title={card.startDate}>시작 {card.startDate.slice(5).replace('-', '/')}</time></small></span>
              <GripVertical size={16} className="grip" aria-hidden="true" />
            </button>
          </article>)}
        </div>
      </section>
    })}
  </div>
}
