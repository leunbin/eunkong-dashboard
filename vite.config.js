import { defineConfig, loadEnv } from 'vite'
import issues from './api/issues.js'
import auth from './api/auth.js'
import storage from './api/storage.js'

// Run the same Vercel handlers on localhost. Secrets never go into Vite's client define map.
function serveApi(server) {
  server.middlewares.use(async (req, res, next) => {
    const url = new URL(req.url, 'http://localhost')
    const handler = url.pathname === '/api/auth' ? auth : url.pathname === '/api/storage' ? storage : url.pathname === '/api/issues' ? issues : null
    if (!handler) return next()
    res.status = code => { res.statusCode = code; return res }
    res.json = data => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(data))
    }
    res.redirect = (code, location) => {
      res.setHeader('Location', location)
      res.status(code).end()
    }
    req.query = Object.fromEntries(url.searchParams)
    try {
      let size = 0
      const chunks = []
      for await (const chunk of req) {
        size += chunk.length
        if (size > 4000000) return res.status(413).end()
        chunks.push(chunk)
      }
      if (size) req.body = JSON.parse(Buffer.concat(chunks).toString())
      await handler(req, res)
    } catch {
      res.status(400).json({ error: 'Invalid request' })
    }
  })
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['GITHUB_', 'PROJECTDESK_'])
  for (const name of ['PROJECTDESK_ACCESS_KEY', 'GITHUB_TOKEN', 'GITHUB_ISSUES_TOKEN', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET']) {
    if (env[name]) process.env[name] ??= env[name]
  }
  return {
    server: { cors: false },
    preview: { cors: false },
    plugins: [{ name: 'projectdesk-api', configureServer: serveApi, configurePreviewServer: serveApi }],
  }
})
