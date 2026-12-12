const dateFormat = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric' })

export function formatDate(value: string) {
  return Number.isNaN(Date.parse(value)) ? value : dateFormat.format(new Date(value))
}
