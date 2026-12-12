import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const owner = 'leunbin'
const cookie = (name, value, seconds) =>
  `__Host-pd-${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`
const read = (req, name) => req.headers.cookie?.split(/; */).find(c => c.startsWith('__Host-pd-' + name + '='))?.split('=')[1]
const signature = expiry => createHmac('sha256', process.env.PROJECTDESK_ACCESS_KEY)
  .update('projectdesk:oauth:v2:' + owner + ':' + expiry).digest('hex')

function equal(a, b) {
  const left = Buffer.from(a || '')
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export function authorized(req) {
  const secret = process.env.PROJECTDESK_ACCESS_KEY
  if (!secret || secret.length < 32) return false
  if (req.headers['x-projectdesk'] !== '1') return false
  const [expiry, mac] = (read(req, 'session') || '').split('.')
  return Number(expiry) > Date.now() && equal(mac, signature(expiry))
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const { GITHUB_CLIENT_ID: client_id, GITHUB_CLIENT_SECRET: client_secret, PROJECTDESK_ACCESS_KEY: key } = process.env
  const enabled = Boolean(client_id && client_secret && key?.length >= 32)
  const action = req.query.action
  if (action === 'status') return res.json({
    enabled, connected: enabled && authorized(req), configured: Boolean(enabled && process.env.GITHUB_TOKEN)
  })
  if (req.method === 'POST' && req.headers['x-projectdesk'] === '1' && action === 'logout') {
    res.setHeader('Set-Cookie', cookie('session', '', 0))
    return res.json({ connected: false })
  } else if (enabled && req.method === 'GET' && action === 'github') {
    const state = randomBytes(32).toString('hex')
    const verifier = randomBytes(48).toString('base64url')
    const code_challenge = createHash('sha256').update(verifier).digest('base64url')
    res.setHeader('Set-Cookie', cookie('oauth', state + '.' + verifier, 600))
    return res.redirect(302, 'https://github.com/login/oauth/authorize?' +
      new URLSearchParams({ client_id, state, code_challenge, code_challenge_method: 'S256' }))
  } else if (enabled && req.method === 'GET' && typeof req.query.code === 'string') {
    const [state, code_verifier] = (read(req, 'oauth') || '').split('.')
    res.setHeader('Set-Cookie', cookie('oauth', '', 0))
    if (!state || !code_verifier || state !== req.query.state) return res.redirect(302, '/?login=failed')
    try {
      const token = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST', headers: { Accept: 'application/json' },
        body: new URLSearchParams({ client_id, client_secret, code_verifier, code: req.query.code })
      }).then(r => r.json())
      if (!token.access_token) throw new Error()
      const account = await fetch('https://api.github.com/user', {
        headers: { Authorization: 'Bearer ' + token.access_token }
      }).then(r => r.json())
      if (account.id !== 155026969 || account.login !== owner) throw new Error()
    } catch {
      return res.redirect(302, '/?login=failed')
    }
  } else return res.status(400).end()

  const expiry = Date.now() + 12 * 3600000
  res.setHeader('Set-Cookie', [cookie('oauth', '', 0), cookie('session', expiry + '.' + signature(expiry), 43200)])
  return res.redirect(302, '/?login=success')
}
