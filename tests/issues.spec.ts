import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { chromium, expect, test } from '@playwright/test'

test('프로젝트 이슈 양방향 생성과 링크 보존', async ({ page }, testInfo) => {
  test.setTimeout(90000)
  const repo = 'leunbin/daily-coding-test'
  const url = 'https://github.com/' + repo + '/issues/'
  const items = [{ number: 18, title: '지난 문제', createdAt: '2026-12-01T01:00:00Z' }]
  const posted: string[] = []
  let review = '**시간 복잡도**를 확인하세요.\n\n- `long` 사용\n\n```java\nlong sum = 0;\n```\n<img src=x>'
  let failReviews = false
  await page.addInitScript(() => {
    FileSystemHandle.prototype.queryPermission = async () => 'granted'
    window.showDirectoryPicker = async () => navigator.storage.getDirectory()
  })
  await page.route('**/api/auth?*', route => route.fulfill({ json: { connected: true, enabled: true } }))
  await page.route('**/api/issues?*', async route => {
    const request = route.request()
    const params = new URL(request.url()).searchParams
    expect(params.get('repo')).toBe(repo)
    if (params.has('pr')) {
      expect(params.get('pr')).toBe('42')
      if (failReviews) return route.fulfill({ status: 403, json: { error: '리뷰 권한이 필요합니다.' } })
      return route.fulfill({ json: { entries: [{
        id: 'discussion_r-11', author: 'reviewer', time: '2026-11-29T05:00:00Z',
        body: review, path: 'solutions/Main.java', line: 12
      }] } })
    }
    if (request.method() === 'POST') {
      const data = request.postDataJSON()
      expect(Object.keys(data).sort()).toEqual(['id', 'since', 'title'])
      posted.push(data.title)
      const item = { number: 19 + posted.length, title: data.title, createdAt: new Date().toISOString(), task: data.id }
      items.push(item)
      await route.fulfill({ json: item })
    } else {
      const after = Number(params.get('after'))
      await route.fulfill({ json: { latest: items.at(-1)!.number, private: false, items: items.filter(i => i.number > after) } })
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: '저장 폴더 연결' }).click()
  await page.getByRole('button', { name: '프로젝트 추가', exact: true }).click()
  await page.getByLabel('폴더 이름').fill('코딩 테스트')
  await page.getByLabel('폴더 이름').press('Enter')
  const settings = page.getByRole('button', { name: '프로젝트 설정', exact: true })
  const close = page.getByRole('button', { name: '프로젝트 설정 닫기' })
  await settings.click()
  await expect(page.getByRole('heading', { name: 'GitHub 저장소 연결' })).toBeVisible()
  await expect(page.getByLabel('GitHub 저장소')).toHaveValue(repo)
  const push = page.getByLabel('할 일에 추가하거나 옮기면 이슈 만들기')
  await expect(push).not.toBeChecked()
  await push.check()
  await page.getByRole('button', { name: '저장소 연결', exact: true }).click()
  const check = page.getByRole('button', { name: '지금 확인' })
  await expect(check).toBeEnabled()
  await expect(page.locator('.card-open')).toHaveCount(0)
  items.push({ number: 19, title: '[오늘] 이진 탐색', createdAt: '2026-12-12T01:00:00Z' })
  await check.click()
  await expect(check).toBeEnabled()
  await close.click()
  const todo = page.locator('.lane.todo .card-open')
  await expect(todo).toHaveCount(1)
  await todo.click()
  await expect(page.getByLabel('업무 제목')).toHaveValue('[오늘] 이진 탐색')
  await expect(page.locator('.task-properties a')).toHaveAttribute('href', url + '19')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.context().route('https://chatgpt.com/**', route => route.fulfill({ contentType: 'text/html', body: 'ChatGPT' }))
  await page.getByRole('button', { name: '리뷰 요청하기' }).click()
  const pr = page.getByLabel('GitHub PR 주소')
  await pr.fill(url + '19')
  await expect(page.getByRole('button', { name: '복사하고 ChatGPT 열기' })).toBeDisabled()
  await pr.fill('https://github.com/' + repo + '/pull/42/files?diff=split')
  const popup = page.context().waitForEvent('page')
  await page.getByRole('button', { name: '복사하고 ChatGPT 열기' }).click()
  const tab = await popup
  await expect(tab).toHaveURL('https://chatgpt.com/')
  await tab.close()
  await page.bringToFront()
  const prompt = await page.evaluate(() => navigator.clipboard.readText())
  expect(prompt).toContain('시간·공간 복잡도')
  expect(prompt).toContain('https://github.com/' + repo + '/pull/42')
  expect(prompt).not.toContain('diff=split')
  expect(prompt).toContain('리뷰 코멘트')
  await page.getByRole('button', { name: '리뷰 요청 닫기' }).click()
  await page.locator('.review-notes summary').click()
  const history = page.locator('.review-notes')
  await expect(history.getByText('@reviewer')).toBeVisible()
  await expect(history.getByText('solutions/Main.java:12')).toBeVisible()
  const body = history.locator('.review-body')
  await expect(body.locator('strong')).toHaveText('시간 복잡도')
  await expect(body.locator('li code')).toHaveText('long')
  await expect(body.locator('pre code')).toHaveText('long sum = 0;')
  await expect(body.locator('img')).toHaveCount(0)
  await expect(history.locator('article a')).toHaveAttribute('href', 'https://github.com/' + repo + '/pull/42#discussion_r11')
  await page.getByLabel('리뷰 기록').fill('오버플로 주의')
  review = '수정된 리뷰입니다.'
  await history.getByRole('button', { name: '리뷰 새로고침' }).click()
  await expect(history.getByText(review)).toBeVisible()
  await expect(history.locator('article')).toHaveCount(1)
  await expect(page.getByLabel('리뷰 기록')).toHaveValue('오버플로 주의')
  failReviews = true
  await expect(page.getByText('저장 완료', { exact: true })).toBeVisible()
  await page.reload()
  await page.locator('.review-notes summary').click()
  await expect(page.getByLabel('리뷰 기록')).toHaveValue('오버플로 주의')
  await expect(history.getByRole('alert')).toContainText('리뷰 권한')
  await expect(history.getByText(review)).toBeVisible()
  failReviews = false
  review = '새 탭에서 돌아온 뒤 갱신된 리뷰'
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(history.getByText(review)).toBeVisible()
  await expect(page.getByText('저장 완료', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '업무 목록', exact: true }).click()
  await page.getByRole('button', { name: '보드 보기' }).click()
  await page.locator('.lane.todo .icon-button').click()
  await page.getByLabel('업무 제목').fill('그래프 연습')
  await expect(page.locator('.task-properties a')).toHaveAttribute('href', url + '20', { timeout: 8000 })
  await page.reload()
  await expect(page.locator('.task-properties a')).toHaveAttribute('href', url + '20')
  await page.getByRole('button', { name: '업무 목록', exact: true }).click()
  await settings.click()
  await check.click()
  await expect(check).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(page.locator('.work-row')).toHaveCount(2)
  expect(posted).toEqual(['그래프 연습'])
  await page.getByRole('button', { name: '새 업무', exact: true }).click()
  await page.getByLabel('업무 제목').fill('백로그에서 이동')
  await expect(page.getByText('저장 완료', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '업무 목록', exact: true }).click()
  await page.getByRole('button', { name: '보드 보기' }).click()
  await page.getByLabel('백로그에서 이동 상태 변경').click()
  await page.getByRole('menuitemradio', { name: '할 일' }).click()
  await expect.poll(() => posted, { timeout: 7500 }).toEqual(['그래프 연습', '백로그에서 이동'])
  await todo.filter({ hasText: '백로그에서 이동' }).click()
  await expect(page.locator('.task-properties a')).toHaveAttribute('href', url + '21')
  await page.getByRole('button', { name: '보드', exact: true }).click()
  await page.getByLabel('백로그에서 이동 상태 변경').click()
  await page.getByRole('menuitemradio', { name: '완료' }).click()
  await page.getByLabel('백로그에서 이동 상태 변경').click()
  await page.getByRole('menuitemradio', { name: '할 일' }).click()
  await settings.click()
  await check.click()
  await expect(check).toBeEnabled()
  expect(posted).toHaveLength(2)
  await expect(page.getByLabel('GitHub 저장소')).toHaveValue(repo)
  await page.locator('.review-template summary').click()
  const chat = 'https://chatgpt.com/c/review-test'
  const chatInput = page.getByLabel('리뷰용 ChatGPT 대화 주소')
  await chatInput.fill('https://chatgpt.com/share/invalid')
  const save = page.getByRole('button', { name: '연결 설정 저장' })
  await expect(save).toBeDisabled()
  await chatInput.fill(chat + '?test=1')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Chrome 확장 다운로드' }).click()
  const archive = await download
  expect(archive.suggestedFilename()).toBe('projectdesk-review-1.1.3.zip')
  const files = unzipSync(await readFile(await archive.path()))
  expect(JSON.parse(strFromU8(files['manifest.json'])).version).toBe('1.1.3')
  await save.click()
  await expect(check).toBeEnabled()
  await close.click()
  await page.getByRole('button', { name: '새 업무', exact: true }).click()
  await page.getByLabel('업무 제목').fill('수동 연결')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('이슈 연결').click()
  await page.getByLabel('이슈 검색 또는 URL').fill('지난')
  await page.getByRole('button', { name: /지난 문제/ }).click()
  await expect(page.locator('.task-properties a')).toHaveAttribute('href', url + '18')
  await button('PR 연결').click()
  const address = 'https://github.com/' + repo + '/pull/42'
  await page.getByLabel('PR 검색 또는 URL').fill(address + '/files')
  await button('#42 연결').click()
  await button('리뷰 요청하기').click()
  await expect(pr).toHaveValue(address)
  await expect(page.locator('.review-dialog a')).toHaveAttribute('href', chat)
  await button('ChatGPT로 전송').click()
  await expect(page.getByText(/확장 프로그램이 연결되지/)).toBeVisible()
  await button('리뷰 요청 닫기').click()

  await button('리뷰 요청하기').click()
  const text = await page.locator('[data-review-send]').getAttribute('data-prompt')
  await button('리뷰 요청 닫기').click()
  const origin = new URL(page.url()).origin
  const folder = testInfo.outputPath('extension')
  await mkdir(folder, { recursive: true })
  for (const [name, data] of Object.entries(files)) await writeFile(testInfo.outputPath('extension', name), data)
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    args: ['--disable-extensions-except=' + folder, '--load-extension=' + folder, '--host-resolver-rules=MAP chatgpt.com ~NOTFOUND'],
  })
  try {
    const policy = "script-src 'sha256-1jrO9354XvTqYOM/3p4VL6ADhhgTZ3Lp8RE/yCyqGIc=' 'self' https://cdn.platform.openai.com/assets/dil/ 'unsafe-eval'"
    const errors: string[] = []
    context.on('console', msg => { if (/Content Security Policy/i.test(msg.text())) errors.push(msg.text()) })
    let draft = ''
    let redirect = false
    let control = '<button data-testid="send-button">Send</button>'
    let alternate = false
    let wrongSelection = false
    await context.route('**/*', route => {
      const url = route.request().url()
      if (url === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<button>전송</button>' })
      if (url === chat && redirect) return route.fulfill({ status: 302, headers: { location: chat + '-other' } })
      if (url === chat || url === chat + '-other') return route.fulfill({
        contentType: 'text/html; charset=utf-8', headers: { 'Content-Security-Policy': policy },
        body: `<nav>${wrongSelection ? '<a aria-current="page" href="/c/other">다른 대화</a>' : ''}</nav>
          <main>${alternate ? '' : '<div data-turn="user">이전 요청</div>'}<textarea id="prompt-textarea" hidden></textarea>
          <div id="thread-bottom"><div class="ProseMirror" contenteditable="true">${draft}</div>${control}</div></main>
          <script src="/fixture.js"></script>`,
      })
      if (url === 'https://chatgpt.com/fixture.js') return route.fulfill({ contentType: 'application/javascript', body: `
        document.addEventListener('paste', event => event.preventDefault())
        function post() {
          const message = document.createElement('div')
          if (document.querySelector('[data-turn]')) message.dataset.turn = 'user'
          message.className = 'posted'
          message.innerText = document.querySelector('.ProseMirror').innerText
          document.body.append(message)
        }
        document.querySelector('button')?.addEventListener('click', post)
        document.addEventListener('keydown', e => { if (e.key === 'Enter') post() })
      ` })
      return route.abort()
    })
    const dashboard = await context.newPage()
    await dashboard.goto(origin)
    await dashboard.evaluate(({chat, text}) => {
      const button = document.querySelector('button')!
      button.dataset.reviewSend = chat
      button.dataset.prompt = text!
      window.addEventListener('message', event => { button.dataset.result = event.data.status })
    }, {chat, text})
    const send = dashboard.getByRole('button')
    async function submit(status: string) {
      await send.evaluate(el => el.removeAttribute('data-result'))
      await dashboard.bringToFront()
      const opened = context.waitForEvent('page', { timeout: 4500 })
      await send.click()
      const tab = await opened
      await expect(send).toHaveAttribute('data-result', status, { timeout: 9500 })
      return tab
    }
    const sent = await submit('sent')
    await expect(sent.locator('[data-turn=user]')).toHaveCount(2)
    await expect(sent.locator('[data-turn=user]').last()).toContainText(address)
    control = '<button id="composer-submit-button" aria-label="전송">↑</button>'
    alternate = true
    const empty = await submit('sent')
    await expect(empty.locator('.posted')).toHaveCount(1)
    await expect(empty.locator('.posted')).toContainText(address)
    control = '<button aria-label="메시지 전송">↑</button>'
    await expect((await submit('sent')).locator('.posted')).toHaveCount(1)
    control = ''
    await expect((await submit('sent')).locator('.posted')).toHaveCount(1)
    control = '<button aria-label="메시지 전송" disabled>↑</button>'
    await expect((await submit('button')).locator('.posted')).toHaveCount(0)
    wrongSelection = true
    await expect((await submit('redirect')).locator('.ProseMirror')).toBeEmpty()
    wrongSelection = false
    draft = '작성 중'
    await expect((await submit('draft')).locator('.ProseMirror')).toHaveText(draft)
    redirect = true
    await submit('redirect')
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
  await page.locator('.review-notes summary').click()
  await expect(history.getByText(review)).toBeVisible()
  await button('관련 PR 변경').click()
  await button('연결 해제').click()
  await button('관련 이슈 변경').click()
  await button('연결 해제').click()
  await expect(page.getByText('저장 완료', { exact: true })).toBeVisible()
  await page.reload()
  await button('PR 연결').waitFor()
  await page.locator('.review-notes summary').click()
  await expect(history.getByText(review)).toBeVisible()
  await button('이슈 연결').click()
  await button('새 이슈 만들기').click()
  await button('생성하고 연결').click()
  await expect(page.locator('.task-properties a')).toHaveAttribute('href', url + '22')
  expect(posted).toEqual(['그래프 연습', '백로그에서 이동', '수동 연결'])
  await expect(page.getByText('저장 완료', { exact: true })).toBeVisible()
  await button('업무 목록').click()
  await settings.click()
  await page.getByRole('button', { name: '연결 해제', exact: true }).click()
  await expect(page.getByRole('button', { name: '저장소 연결', exact: true })).toBeVisible()
})
