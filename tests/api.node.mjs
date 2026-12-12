import { test } from 'node:test'
import assert from 'node:assert/strict'
import auth from '../api/auth.js'
import storage from '../api/storage.js'

const key = 'x'.repeat(40)
process.env.PROJECTDESK_ACCESS_KEY = key
process.env.GITHUB_TOKEN = 'test-only'
process.env.GITHUB_CLIENT_ID = 'test'
process.env.GITHUB_CLIENT_SECRET = 'test'
const headers = { 'x-projectdesk': '1' }
async function call(handler, query, body, extra = {}) {
  const res = {
    code: 200, headers: {},
    setHeader(name, value) { this.headers[name] = value },
    status(code) { this.code = code; return this },
    json(data) { this.data = data },
    end() {},
    redirect(code, url) { this.code = code; this.location = url }
  }
  await handler({ method: body ? 'POST' : 'GET', query, body, headers: { ...headers, ...extra } }, res)
  return res
}

async function ownerSession(t) {
  const start = await call(auth, { action: 'github' })
  const cookie = start.headers['Set-Cookie'].split(';')[0]
  const state = new URL(start.location).searchParams.get('state')
  const mock = t.mock.method(globalThis, 'fetch', async url => Response.json(url.endsWith('/user')
    ? { login: 'leunbin', id: 155026969 } : { access_token: 'test' }))
  const login = await call(auth, { code: 'example', state }, null, { cookie })
  mock.mock.restore()
  assert.match(login.headers['Set-Cookie'][1], /HttpOnly; Secure/)
  return login.headers['Set-Cookie'][1].split(';')[0]
}

test('OAuth 전용 로그인 및 저장소 접근 제한', async t => {
  const cookie = await ownerSession(t)
  t.mock.method(globalThis, 'fetch', async () => Response.json({ private: false }))
  assert.equal((await call(storage, { op: 'index' })).code, 401)
  const bearer = { authorization: 'Bearer ' + key }
  assert.equal((await call(auth, { action: 'login' }, {}, bearer)).code, 400)
  assert.equal((await call(storage, { op: 'index' }, null, bearer)).code, 401)
  assert.equal((await call(auth, { action: 'status' }, null, { cookie })).data.connected, true)
  assert.equal((await call(storage, { op: 'index' }, null, { cookie, 'x-projectdesk': '' })).code, 401)
  assert.equal((await call(storage, { op: 'index' }, null, { cookie })).code, 403)
})

test('빈 저장소 초기화, 변경된 HEAD 차단 및 강제 갱신 없는 커밋', async t => {
  const cookie = await ownerSession(t)
  const parent = '1'.repeat(40)
  const sha = '2'.repeat(40)
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = url.split('dashboard-docs')[1]
    requests.push([path, options.method, options.body && JSON.parse(options.body)])
    if (!path) return Response.json({ private: true, size: 0, default_branch: 'main' })
    if (path === '/contents/cards/.gitkeep') return Response.json({ commit: { sha: parent } })
    if (path === '/git/ref/heads/main') return Response.json({ object: { sha: parent } })
    if (path === '/git/commits/' + parent) return Response.json({ tree: { sha } })
    return Response.json({ sha })
  })
  const request = (op, body) => call(storage, { op }, body, { cookie })
  assert.equal((await request('initialize', {})).data.head, parent)
  const changes = [{ path: 'cards/설계/문서.md', sha }]
  assert.equal((await request('commit', { head: parent, changes: [{ path: 'cards/../secret', sha }] })).code, 400)
  assert.equal((await request('commit', { head: sha, changes })).code, 409)
  assert.equal(requests.some(r => r[1] === 'PATCH'), false)
  assert.equal((await request('commit', { head: parent, changes })).code, 200)
  assert.deepEqual(requests.at(-1), ['/git/refs/heads/main', 'PATCH', { sha, force: false }])
})

test('GitHub OAuth 상태 검증과 소유자 제한', async t => {
  process.env.GITHUB_CLIENT_ID = 'test'
  process.env.GITHUB_CLIENT_SECRET = 'test'
  const start = await call(auth, { action: 'github' })
  const cookie = start.headers['Set-Cookie'].split(';')[0]
  const state = new URL(start.location).searchParams.get('state')
  let id = 42
  t.mock.method(globalThis, 'fetch', async url => Response.json(url.endsWith('/user') ? { login: 'leunbin', id } : { access_token: 'test' }))
  const finish = state => call(auth, { state, code: 'example' }, null, { cookie })
  assert.equal((await finish('invalid')).location, '/?login=failed')
  assert.equal((await finish(state)).location, '/?login=failed')
  id = 155026969
  assert.equal((await finish(state)).location, '/?login=success')
})

test('이슈 목록에서 PR 제외 및 업무 식별자를 통한 재시도 중복 방지', async t => {
  const { default: issues } = await import('../api/issues.js')
  const cookie = await ownerSession(t)
  const query = { repo: 'leunbin/daily-coding-test', after: '10' }
  let writes = 0
  const items = [
    { number: 12, title: 'PR', pull_request: {} },
    { number: 11, title: '새 문제', state: 'open' },
    { number: 10, title: '이미 처리한 문제' }
  ]
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (options.method === 'POST') {
      writes++
      const item = { ...JSON.parse(options.body), number: 13 }
      items.unshift(item)
      return Response.json(item)
    }
    if (url.includes('/pulls?')) return Response.json([items[0]])
    if (url.includes('/issues?')) return Response.json(items)
    return Response.json({ owner: { id: 155026969 }, has_issues: true })
  })
  assert.equal((await call(issues, query)).code, 401)
  assert.equal((await call(issues, { repo: '../unsafe' }, null, { cookie })).code, 400)
  const result = await call(issues, query, null, { cookie })
  assert.deepEqual(result.data.items.map(i => i.title), ['새 문제'])
  const list = kind => call(issues, { repo: query.repo, list: kind }, null, { cookie })
  assert.equal((await list('invalid')).code, 400)
  assert.deepEqual((await list('issues')).data.items.map(i => i.number), [11, 10])
  assert.deepEqual((await list('pulls')).data.items, [{ number: 12, title: 'PR', closed: false }])
  const card = { id: 'example', title: '문제 풀이', since: new Date().toISOString() }
  for (let i = 0; i < 2; i++) {
    const response = await call(issues, query, card, { cookie })
    assert.equal(response.data.number, 13)
    assert.equal(response.data.title, card.title)
  }
  assert.equal(writes, 1)
})

test('PR 리뷰와 인라인·대화 댓글을 페이지별로 읽고 중복과 미게시 리뷰를 제외한다', async t => {
  const { default: issues } = await import('../api/issues.js')
  const cookie = await ownerSession(t)
  const query = { repo: 'leunbin/daily-coding-test', pr: '42' }
  const item = { id: 13, body: '리뷰', user: { login: 'reviewer' }, created_at: '2026-11-01T12:00:00Z' }
  const paths = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.method, 'GET')
    const path = new URL(url).pathname
    paths.push(path)
    if (path.endsWith('/pulls/42/reviews')) return Response.json([
      { ...item, submitted_at: '2026-11-02T12:00:00Z' },
      { ...item, id: 22, state: 'PENDING' }, { ...item, id: 23, body: '' },
    ])
    if (path.endsWith('/pulls/42/comments')) return Response.json([{ ...item, path: 'Main.java', original_line: 17 }])
    if (path.endsWith('/issues/42/comments')) return Response.json(url.endsWith('page=1')
      ? Array(100).fill(item) : [{ ...item, id: 14, body: '두 번째 페이지' }])
    return Response.json({ owner: { id: 155026969 } })
  })
  assert.equal((await call(issues, query)).code, 401)
  assert.equal((await call(issues, { ...query, pr: '../' }, null, { cookie })).code, 400)
  assert.equal(paths.length, 0)
  const response = await call(issues, query, null, { cookie })
  assert.equal(response.code, 200)
  const rows = response.data.entries
  assert.equal(rows.length, 4)
  assert.equal(rows[0].id, 'pullrequestreview-13')
  assert.equal(rows.find(r => r.path === 'Main.java').line, 17)
  assert.ok(rows.some(r => r.body === '두 번째 페이지'))
})
