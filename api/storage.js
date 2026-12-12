import { timingSafeEqual } from 'node:crypto'

const base = 'https://api.github.com/repos/leunbin/eunkong-dashboard-docs/contents'
function authorized(req) {
  const secret = process.env.PROJECTDESK_ACCESS_KEY
  if (!secret || secret.length < 32) return false
  const actual = Buffer.from(req.headers.authorization || '')
  const expected = Buffer.from('Bearer ' + secret)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (!authorized(req)) return res.status(401).json({error:'Unauthorized'})
  if (!process.env.GITHUB_TOKEN) return res.status(503).json({error:'Storage not configured'})
  const method = req.method
  if (!['GET','PUT','DELETE'].includes(method)) return res.status(405).end()
  const path = req.query.path
  if (typeof path !== 'string' || !/^(cards|attachments)(\/|$)/.test(path) ||
      path.split('/').some(p => !p || p === '.' || p === '..' || p.includes('\\') || /[\x00-\x1f]/.test(p))) {
    return res.status(400).json({error:'Invalid path'})
  }
  const body = req.body || {}
  if (method === 'PUT' && (typeof body.content !== 'string' || body.content.length > 3000000))
    return res.status(400).json({error:'Invalid content'})
  if (method === 'DELETE' && !/^[a-f0-9]{40}$/.test(body.sha || ''))
    return res.status(400).json({error:'SHA required'})
  if (body.sha !== undefined && !/^[a-f0-9]{40}$/.test(body.sha))
    return res.status(400).json({error:'Invalid SHA'})
  try {
    const response = await fetch(base + '/' + path.split('/').map(encodeURIComponent).join('/') + (method === 'GET' ? '?ref=main' : ''), {
      method,
      headers: {Authorization:'Bearer ' + process.env.GITHUB_TOKEN, Accept:'application/vnd.github+json', 'Content-Type':'application/json', 'X-GitHub-Api-Version':'2022-11-28'},
      ...(method === 'GET' ? {} : {body:JSON.stringify({branch:'main',message:method + ' ' + path,...(method === 'PUT' ? {content:body.content} : {}),...(body.sha ? {sha:body.sha} : {})})})
    })
    if (!response.ok) return res.status([404,409,422,429].includes(response.status) ? response.status : 502).json({error:'Storage request failed'})
    return res.status(200).json(await response.json())
  } catch {
    return res.status(502).json({error:'Storage unavailable'})
  }
}
