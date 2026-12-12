// Store calendar days without converting them to UTC at midnight.
export function localDay(date = new Date()) {
  if (Number.isNaN(date.getTime())) return ''
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export function readDay(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined
}
