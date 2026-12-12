import { authorized } from './auth.js'

const repo = 'https://api.github.com/repos/leunbin/eunkong-dashboard-docs'
const hash = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)
const valid = path => typeof path === 'string' && /^(cards|attachments|업무)(\/|$)/.test(path) &&
  path.split('/').every(part => part && part !== '.' && part !== '..' && !/[\\\x00-\x1f]/.test(part))
const encoded = path => path.split('/').map(encodeURIComponent).join('/')
const contentOK = content => typeof content === 'string' && content.length <= 3000000 && /^[a-zA-Z0-9+/]*={0,2}$/.test(content)

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (!authorized(req)) return res.status(401).json({ error: 'Unauthorized' })
  if (!process.env.GITHUB_TOKEN) return res.status(503).json({ error: 'Storage not configured' })
  const { op, path, ref } = req.query
  const body = req.body || {}
  const bad = () => res.status(400).json({ error: 'Invalid request' })
  async function github(url, method = 'GET', data, raw = false) {
    const response = await fetch(repo + url, {
      method, redirect: 'error',
      headers: { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN, 'Content-Type': 'application/json',
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' },
      ...(data ? { body: JSON.stringify(data) } : {})
    })
    if (!response.ok) throw Object.assign(new Error(), { status: response.status })
    return raw ? Buffer.from(await response.arrayBuffer()).toString('base64') : response.json()
  }
  try {
    const info = await github('')
    if (!info.private) return res.status(403).json({ error: 'Private repository required' })
    if (op === 'index' && req.method === 'GET') {
      let head
      try {
        head = await github('/git/ref/heads/main')
      } catch (error) {
        if ([404, 409].includes(error.status) && info.size === 0) return res.json({ head: null, files: [] })
        throw error
      }
      const result = await github('/git/trees/' + head.object.sha + '?recursive=1')
      if (result.truncated) return res.status(413).json({ error: 'Tree too large' })
      const files = result.tree.filter(f => valid(f.path) && f.type === 'blob' && f.mode === '100644')
        .map(({ path, sha, size }) => ({ path, sha, size }))
      return res.json({ head: head.object.sha, files })
    }
    if (op === 'initialize' && req.method === 'POST') {
      if (info.size !== 0 || info.default_branch !== 'main') return bad()
      // A repository without a first commit cannot accept Git Database writes.
      const init = await github('/contents/cards/.gitkeep', 'PUT',
        { message: 'Initialize ProjectDesk', content: '' })
      return res.json({ head: init.commit.sha })
    }
    if (op === 'commit' && req.method === 'POST') {
      const { head: parent, changes } = body
      if (!hash(parent) || !Array.isArray(changes) || !changes.length ||
          changes.some(c => !valid(c?.path) || !c.path.includes('/') || !(hash(c.sha) || c.sha === null))) return bad()
      const current = await github('/git/ref/heads/main')
      if (current.object.sha !== parent) return res.status(409).json({ error: 'Head changed' })
      const base = await github('/git/commits/' + parent)
      const tree = await github('/git/trees', 'POST', { base_tree: base.tree.sha,
        tree: changes.map(({ path, sha }) => ({ path, mode: '100644', type: 'blob', sha })) })
      const commit = await github('/git/commits', 'POST', {
        message: 'ProjectDesk · ' + changes.length + ' changes', tree: tree.sha, parents: [parent]
      })
      await github('/git/refs/heads/main', 'PATCH', { sha: commit.sha, force: false })
      return res.json({ head: commit.sha })
    }
    if (!valid(path)) return bad()
    if (op === 'blob' && req.method === 'POST' && contentOK(body.content)) {
      const blob = await github('/git/blobs', 'POST', { content: body.content, encoding: 'base64' })
      return res.json({ sha: blob.sha })
    }
    const url = '/contents/' + encoded(path)
    if (op === 'blob' && req.method === 'GET' && hash(ref))
      return res.json({ content: await github(url + '?ref=' + ref, 'GET', undefined, true) })
    if (op) return bad()
    if (req.method === 'GET') return res.json(await github(url + '?ref=main'))
    if (!['PUT', 'DELETE'].includes(req.method)) return res.status(405).end()
    if (req.method === 'PUT' && !contentOK(body.content)) return bad()
    if ((req.method === 'DELETE' || body.sha !== undefined) && !hash(body.sha)) return bad()
    return res.json(await github(url, req.method, { branch: 'main', message: req.method + ' ' + path,
      ...(req.method === 'PUT' ? { content: body.content } : {}), ...(body.sha ? { sha: body.sha } : {}) }))
  } catch (error) {
    return res.status([404, 409, 422, 429].includes(error.status) ? error.status : 502).json({ error: 'Storage request failed' })
  }
}
