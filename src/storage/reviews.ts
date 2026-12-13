export type ReviewEntry = {
  id: string
  author: string
  time: string
  body: string
  path: string
  line: number | null
}
export type ReviewThread = { url: string; entries: ReviewEntry[]; detached?: boolean }

export function linkedPR(threads?: ReviewThread[]) {
  return threads?.[0]?.detached ? undefined : threads?.[0]?.url
}

export function changePR(threads: ReviewThread[] = [], url?: string): ReviewThread[] {
  if (!url) return threads.map(thread => ({ ...thread, detached: true }))
  const selected = threads.find(item => item.url === url)
  return [{ url, entries: selected?.entries ?? [] }]
}

export function parsePullRequest(input: string) {
  const match = input.trim().match(/^https:\/\/github\.com\/([a-z\d][a-z\d-]{0,38}\/[\w.-]{1,100})\/pull\/([1-9]\d*)(?:[/?#][^\s]*)?$/i)
  if (!match || /\/\.{1,2}$/.test(match[1])) return
  const repo = match[1].toLowerCase()
  return { repo, number: match[2], url: 'https://github.com/' + repo + '/pull/' + match[2] }
}

export function readThreads(value: unknown): ReviewThread[] | undefined {
  if (!Array.isArray(value)) return
  const threads: ReviewThread[] = []
  for (const item of value) {
    const target = typeof item?.url === 'string' && parsePullRequest(item.url)
    if (!target || !Array.isArray(item.entries)) continue
    const entries = item.entries.filter((e: ReviewEntry) =>
      typeof e?.id === 'string' && /^(pullrequestreview-|discussion_r-|issuecomment-)\d+$/.test(e.id) &&
      typeof e.author === 'string' && typeof e.body === 'string' && typeof e.path === 'string' &&
      typeof e.time === 'string' && Number.isFinite(Date.parse(e.time)) &&
      (e.line === null || Number.isSafeInteger(e.line)))
    threads.push({ url: target.url, entries, ...(item.detached === true ? { detached: true } : {}) })
    // Older cards also stored previous PRs after the current one.
    break
  }
  return threads.length ? threads : undefined
}

export async function loadReviews(url: string, signal: AbortSignal) {
  const target = parsePullRequest(url)
  if (!target) throw new Error('PR 주소를 확인하세요.')
  const params = new URLSearchParams({ repo: target.repo, pr: target.number })
  const response = await fetch('/api/issues?' + params, {
    cache: 'no-store', headers: { 'X-ProjectDesk': '1' }, signal,
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'GitHub 리뷰를 가져오지 못했습니다.')
  const result = readThreads([{ url, entries: data.entries }])?.[0]
  if (!result || result.entries.length !== data.entries.length) throw new Error('리뷰 데이터를 확인할 수 없습니다.')
  return result.entries
}
