import { ChevronDown, ListFilter, RotateCcw } from 'lucide-react'
import { statuses, statusLabels, type Card, type Status } from '../../storage/types'

export type Filters = { status?: Status; from?: string; to?: string }

export function filterTasks(cards: Card[], { status, from, to }: Filters) {
  return cards.filter(card =>
    (!status || card.status === status) &&
    (!from || (card.dueDate ?? card.startDate) >= from) &&
    (!to || card.startDate <= to))
}

type Props = { value: Filters; onChange: (filters: Filters) => void; count: number; total: number }

export function WorkFilters({ value, onChange, count, total }: Props) {
  const { status, from, to } = value
  return <div className="task-filters" role="group" aria-label="업무 필터">
    <div className="filter-status">
      <ListFilter size={15} aria-hidden="true" />
      <span aria-hidden="true">{status ? statusLabels[status] : '모든 상태'}</span>
      <select aria-label="상태 필터" value={status ?? ''} onChange={event => {
        onChange({ ...value, status: statuses.find(item => item === event.target.value) })
      }}>
        <option value="">모든 상태</option>
        {statuses.map(item => <option key={item} value={item}>{statusLabels[item]}</option>)}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </div>
    <div className="filter-period" role="group" aria-label="조회 기간">
      <input type="date" aria-label="조회 시작일" value={from ?? ''} max={to || undefined}
        onChange={e => { if (e.target.validity.valid) onChange({ ...value, from: e.target.value }) }} />
      <span>~</span>
      <input type="date" aria-label="조회 종료일" value={to ?? ''} min={from || undefined}
        onChange={e => { if (e.target.validity.valid) onChange({ ...value, to: e.target.value }) }} />
    </div>
    <button type="button" className="button quiet" disabled={!status && !from && !to} onClick={() => onChange({})}>
      <RotateCcw size={14} /> 초기화
    </button>
    <span aria-live="polite">{count} / {total}건</span>
  </div>
}
