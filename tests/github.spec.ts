import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'

test('프로젝트와 첨부 동기화, 칸반 자동 반영, 원격 변경 및 충돌 보존', async ({ page }) => {
  const blobs = new Map<string, Buffer>()
  const files = new Map<string, string>()
  const store = (bytes: Buffer) => {
    const hash = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex')
    blobs.set(hash, bytes)
    return hash
  }
  let head: string | null = null
  let loggedIn = false
  let failNextCommit = false
  await page.route('**/api/auth?*', async route => {
    const action = new URL(route.request().url()).searchParams.get('action')
    if (action === 'github') {
      loggedIn = true
      return route.fulfill({ status: 302, headers: { Location: '/?login=success' } })
    }
    if (action === 'logout') loggedIn = false
    await route.fulfill({ json: { connected: loggedIn, enabled: true } })
  })
  await page.route('**/api/storage?*', async route => {
    const request = route.request()
    const query = new URL(request.url()).searchParams
    const path = query.get('path')!
    const body = request.postDataJSON()
    expect(loggedIn).toBe(true)
    if (query.get('op') === 'index') {
      await route.fulfill({ json: { head, files: [...files].map(([path, sha]) => ({ path, sha, size: blobs.get(sha)!.length })) } })
    } else if (query.get('op') === 'initialize') {
      expect(head).toBeNull()
      head = '1'.repeat(40)
      await route.fulfill({ json: { head } })
    } else if (query.get('op') === 'commit') {
      if (failNextCommit) {
        failNextCommit = false
        return route.fulfill({ status: 502, json: {} })
      }
      expect(body.head).toBe(head)
      for (const change of body.changes) {
        if (change.sha === null) files.delete(change.path)
        else files.set(change.path, change.sha)
      }
      head = createHash('sha1').update(JSON.stringify([...files])).digest('hex')
      await route.fulfill({ json: { head } })
    } else if (request.method() === 'POST') {
      await route.fulfill({ json: { sha: store(Buffer.from(body.content, 'base64')) } })
    } else {
      await route.fulfill({ json: { content: blobs.get(files.get(path)!)!.toString('base64') } })
    }
  })
  await page.addInitScript(() => {
    FileSystemHandle.prototype.queryPermission = async () => 'granted'
    window.showDirectoryPicker = async () => navigator.storage.getDirectory()
  })
  await page.goto('/')
  await page.getByRole('button', { name: '저장 폴더 연결' }).click()
  await page.getByRole('button', { name: '프로젝트 추가', exact: true }).click()
  await page.getByLabel('폴더 이름').fill('연동')
  await page.getByLabel('폴더 이름').press('Enter')
  await page.getByRole('button', { name: '새 업무', exact: true }).click()
  await page.getByLabel('업무 제목').fill('첫 문서')
  await expect(page.getByText('저장 완료')).toBeVisible()
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const dir = await root.getDirectoryHandle('attachments')
    const stream = await (await dir.getFileHandle('그림.png', { create: true })).createWritable()
    await stream.write(new Uint8Array([0, 132, 255]))
    await stream.close()
  })
  const settings = page.getByRole('button', { name: '설정', exact: true })
  await settings.click()
  await expect(page.locator('input[type=password]')).toHaveCount(0)
  const login = page.getByRole('link', { name: 'GitHub로 로그인' })
  await login.click()
  await page.getByRole('button', { name: '변경 사항 확인' }).click()
  const first = page.getByRole('button', { name: '첫 동기화 시작' })
  await expect(first).toBeEnabled()
  expect(files.size).toBe(0)
  const dialog = page.getByRole('dialog', { name: 'GitHub 동기화 실패' })
  failNextCommit = true
  await first.click()
  await dialog.getByRole('button', { name: '변경 사항 확인' }).click()
  await expect(dialog).toBeHidden()
  await first.click()
  await expect(page.getByText(/동기화 완료/)).toBeVisible()
  const path = 'cards/연동/연동-0001-첫 문서.md'
  const content = () => blobs.get(files.get(path)!)!.toString()
  expect(content()).toContain('status: backlog')
  expect(blobs.get(files.get('attachments/그림.png')!)).toEqual(Buffer.from([0,132,255]))
  await page.getByRole('switch').check()
  await page.locator('.sidebar').getByRole('button', { name: '연동', exact: true }).click()
  failNextCommit = true
  await page.getByLabel('첫 문서 상태 변경').click()
  await page.getByRole('menuitemradio', { name: '진행 중' }).click()
  await expect(dialog).toBeVisible()
  expect(content()).toContain('status: backlog')
  await dialog.getByRole('button', { name: '다시 동기화' }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(content, { timeout: 8000 }).toContain('status: doing')
  await settings.click()
  await page.getByRole('switch').uncheck()
  files.set(path, store(Buffer.from(content().replace('status: doing', 'status: done'))))
  const inspect = page.getByRole('button', { name: '변경 사항 확인' })
  await inspect.click()
  await page.getByRole('button', { name: '변경 사항 적용' }).click()
  await expect(page.getByText(/다운로드 1건/)).toBeVisible()
  await page.locator('.sidebar').getByRole('button', { name: '연동', exact: true }).click()
  await expect(page.locator('.lane.done .card-open')).toHaveCount(1)
  await page.locator('.card-open').click()
  await page.getByLabel('상태', { exact: true }).selectOption('blocked')
  await expect(page.getByText('저장 완료')).toBeVisible()
  await settings.click()
  files.set(path, store(Buffer.from(content() + '\n원격 편집')))
  await inspect.click()
  await expect(page.getByRole('alert')).toContainText('양쪽에서 변경')
  await expect(page.getByText('변경 사항 적용')).toHaveCount(0)
  expect(content()).toContain('원격 편집')
  // A new browser workspace can pull the private repository without touching the first folder.
  await page.getByRole('button', { name: '연결 해제' }).click()
  await page.getByRole('button', { name: '브라우저 저장소 사용' }).click()
  await inspect.click()
  await first.click()
  await expect(page.getByText(/동기화 완료/)).toBeVisible()
  await page.locator('.sidebar').getByRole('button', { name: '연동', exact: true }).click()
  await expect(page.locator('.lane.done .card-open')).toHaveCount(1)
  await settings.click()
  await page.getByText('로그아웃').click()
  await expect(login).toBeVisible()
})
