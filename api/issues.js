import { pullReviews } from './lib/pullReviews.js'
import { authorized } from './auth.js'

const repository = /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i
const marker = /<!-- projectdesk:([a-zA-Z0-9_-]+) -->/
const summary = item => ({
  number: item.number, title: item.title, createdAt: item.created_at,
  closed: item.state === 'closed', task: item.body?.match(marker)?.[1]
})

export default async function issues(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (!authorized(req)) return res.status(401).json({ error: '설정에서 GitHub에 다시 로그인하세요.' })
  const { repo, after, pr, list } = req.query
  const token = process.env.GITHUB_ISSUES_TOKEN || process.env.GITHUB_TOKEN
  if (!token) return res.status(503).json({ error: '서버에 이슈용 토큰을 설정하세요.' })
  if (typeof repo !== 'string' || !repository.test(repo) || ['.', '..'].includes(repo.split('/')[1]))
    return res.status(400).json({ error: '저장소 주소를 확인하세요.' })
  const write = req.method === 'POST'
  if (pr !== undefined && (write || typeof pr !== 'string' || !/^[1-9]\d*$/.test(pr)))
    return res.status(400).json({ error: 'PR 번호를 확인하세요.' })
  if (list !== undefined && (write || !['issues', 'pulls'].includes(list)))
    return res.status(400).json({ error: '목록 유형을 확인하세요.' })
  const { id, title, since } = req.body || {}
  if (!write && req.method !== 'GET') return res.status(405).end()
  if (write && (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
      typeof title !== 'string' || !title.trim() || title.length > 256 || !Number.isFinite(Date.parse(since))))
    return res.status(400).json({ error: '업무 제목은 1~256자로 입력하세요.' })
  if (!write && after !== undefined && !/^\d+$/.test(after)) return res.status(400).end()

  async function github(path, body) {
    const response = await fetch('https://api.github.com/repos/' + repo + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {})
    })
    if (!response.ok) throw Object.assign(new Error(), { status: response.status })
    return response.json()
  }

  try {
    const info = await github('')
    if (info.owner?.id !== 155026969 && !info.permissions?.push)
      return res.status(403).json({ error: '본인 소유 또는 쓰기 권한이 있는 저장소만 연결할 수 있습니다.' })
    if (pr) return res.json({ entries: await pullReviews(github, pr) })
    if (list) {
      const items = []
      for (let page = 1; page <= 20; page++) {
        const batch = await github('/' + list + '?state=all&sort=updated&direction=desc&per_page=100&page=' + page)
        for (const item of batch) {
          if (list === 'issues' && item.pull_request) continue
          items.push({ number: item.number, title: item.title, closed: item.state === 'closed' })
        }
        if (batch.length < 100) return res.json({ items })
      }
      return res.json({ items, truncated: true })
    }
    if (!info.has_issues) return res.status(422).json({ error: '저장소에서 Issues 기능을 켜 주세요.' })
    const items = []
    let latest = Number(after || 0)
    for (let page = 1; ; page++) {
      const params = new URLSearchParams({ state: 'all', sort: 'created', direction: 'desc',
        per_page: '100', page: String(page) })
      if (write) params.set('since', new Date(Date.parse(since) - 60000).toISOString())
      const batch = await github('/issues?' + params)
      for (const item of batch) {
        latest = Math.max(latest, item.number)
        if (item.pull_request) continue
        const issue = summary(item)
        if (write && issue.task === id) return res.json(issue)
        if (!write && after !== undefined && issue.number > Number(after)) items.push(issue)
      }
      if (batch.length < 100 || (!write && (after === undefined || batch.some(item => item.number <= Number(after))))) break
      if (page >= 20) return res.status(422).json({ error: '한 번에 확인할 수 있는 이슈 수를 초과했습니다.' })
    }
    if (!write) return res.json({ latest, items: items.reverse(), private: info.private })
    const created = await github('/issues', { title, body: '<!-- projectdesk:' + id + ' -->' })
    return res.json(summary(created))
  } catch (e) {
    if (pr && e.status === 413) return res.status(413).json({ error: '리뷰가 너무 많습니다. GitHub에서 확인하세요.' })
    const status = [403, 404, 422, 429].includes(e.status) ? e.status : 502
    if (list) return res.status(status).json({ error: '목록을 불러오지 못했어요. 저장소의 Issues 또는 Pull requests 읽기 권한을 확인하세요.' })
    if (pr) return res.status(status).json({ error: [403, 404].includes(status)
      ? 'PR 주소와 서버 토큰의 Pull requests 읽기 권한을 확인하세요.'
      : '리뷰를 가져오지 못했어요. 잠시 후 다시 시도하세요.' })
    return res.status(status).json({ error: [403, 404].includes(status)
      ? '저장소 주소와 서버 토큰의 Issues 읽기·쓰기 권한을 확인하세요.' : '이슈 동기화에 실패했습니다. 잠시 후 다시 시도하세요.' })
  }
}
