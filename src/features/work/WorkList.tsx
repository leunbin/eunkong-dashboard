import { localDay } from '../../storage/dates'
import { statusLabels, type Card } from '../../storage/types'
import { formatDate } from './formatDate'

export function WorkList({ cards, onOpen, working }: { cards: Card[]; onOpen: (card: Card) => void; working: boolean }) {
  return <div className="work-list">
    <table aria-label="업무 목록">
      <thead><tr>
        <th scope="col">번호</th><th scope="col">제목</th><th scope="col">상태</th><th scope="col">시작일</th><th scope="col">마감일</th><th scope="col">수정일</th>
      </tr></thead>
      <tbody>
        {cards.map(card => <tr className="work-row" key={card.id} onClick={() => onOpen(card)}>
          <td className="card-number">{card.workNumber ? '#' + card.workNumber : '—'}</td>
          <td><button className="work-title" type="button" disabled={working}>{card.title}</button></td>
          <td><span className={'work-status ' + card.status}><span className="status-dot" aria-hidden="true" />{statusLabels[card.status]}</span></td>
          <td className="work-date">{card.startDate}</td>
          <td className={card.dueDate && card.status !== 'done' && card.dueDate < localDay() ? 'late-date' : 'work-date'}>{card.dueDate ?? '—'}</td>
          <td className="work-date">{formatDate(card.updatedAt)}</td>
        </tr>)}
        {!cards.length && <tr><td className="work-empty" colSpan={6}>표시할 업무가 없습니다.</td></tr>}
      </tbody>
    </table>
  </div>
}
