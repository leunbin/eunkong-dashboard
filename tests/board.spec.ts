import { expect, test, type Page } from '@playwright/test'
import { parse } from 'yaml'
import { readFile } from 'node:fs/promises'

const title = '프로젝트: "책상"'
const filename = '한글 파일 (초안).txt'
const attachmentTitle = '한글 파일 (초안)'
const workFilename = '테스트-0001-프로젝트_ _책상_.md'
const defaultWorkPath = 'cards/테스트/' + workFilename
const secondWorkPath = 'cards/테스트/테스트-0002-승인 대기.md'
const renamedWorkPath = 'cards/테스트/테스트-0001-마지막 제목.md'

async function createProject(page: Page) {
  await page.getByRole('button', { name: '프로젝트 추가', exact: true }).click()
  await page.getByLabel('폴더 이름').fill('테스트')
  await page.getByLabel('폴더 이름').press('Enter')
  await expect(page.getByRole('heading', { name: '테스트', exact: true })).toBeVisible()
}

async function disk(page: Page) {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const cards = await root.getDirectoryHandle('cards')
    const attachments = await root.getDirectoryHandle('attachments')
    const files: Record<string, string> = {}
    async function visit(directory: FileSystemDirectoryHandle, prefix: string) {
      for await (const [name, handle] of directory.entries()) {
        if (name.startsWith('.')) continue
        if (handle.kind === 'directory') await visit(handle as FileSystemDirectoryHandle, prefix + name + '/')
        else files[prefix + name] = await (await (handle as FileSystemFileHandle).getFile()).text()
      }
    }
    await visit(cards, 'cards/')
    await visit(attachments, 'attachments/')
    return files
  })
}

test('카드와 첨부를 저장하고 다시 열며, 충돌과 연결 해제를 처리한다', async ({ page }) => {
  // Only the OS dialog is substituted. Chrome stores real handles and files in a fresh browser profile.
  await page.addInitScript(() => {
    const prototype = FileSystemHandle.prototype
    const permission = prototype.queryPermission
    prototype.queryPermission = async function (descriptor) {
      return await this.isSameEntry(await navigator.storage.getDirectory()) ? 'granted' : permission.call(this, descriptor)
    }
    window.showDirectoryPicker = async () => navigator.storage.getDirectory()
  })
  const errors: string[] = []
  const external: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (new URL(request.url()).origin !== 'http://127.0.0.1:4173') external.push(request.url())
  })
  await page.goto('/')
  await page.getByRole('button', { name: '저장 폴더 연결' }).click()
  await expect(page.getByRole('heading', { name: '홈', exact: true })).toBeVisible()
  const navigation = page.getByRole('navigation', { name: '작업공간' })
  await expect(navigation.getByRole('button', { name: '보드', exact: true })).toHaveCount(0)
  await expect(navigation.getByRole('button', { name: '업무', exact: true })).toHaveCount(0)
  await createProject(page)
  await expect(page.locator('.lane h2')).toHaveText(['백로그', '할 일', '진행 중', '막힘', '완료'])
  for (const [state, color] of [
    ['백로그', 'rgb(23, 23, 26)'], ['할 일', 'rgb(119, 115, 126)'], ['진행 중', 'rgb(40, 104, 199)'],
    ['막힘', 'rgb(200, 55, 75)'], ['완료', 'rgb(35, 130, 83)'],
  ]) {
    await expect(page.getByRole('region', { name: state, exact: true }).locator('.status-dot')).toHaveCSS('background-color', color)
  }
  await page.getByRole('button', { name: '새 업무' }).click()
  const detail = page.getByRole('region', { name: '업무 상세' })
  await expect(detail).toBeVisible()
  expect(decodeURI(new URL(page.url()).hash)).toBe('#/업무/new/테스트')
  await expect(page.getByRole('dialog', { name: '카드 상세' })).toHaveCount(0)
  await page.getByLabel('업무 제목').fill(title)
  await expect(detail.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible()
  expect((await disk(page))[defaultWorkPath]).toContain('책상')

  const imported = '**강조 문장**\n\n| 항목 | 값 |\n| --- | --- |\n| 예시 | 1 |\n\n![remote](https://example.org/img.png)'
  await page.evaluate(async ({ text, name }) => {
    const root = await navigator.storage.getDirectory()
    const work = await (await root.getDirectoryHandle('cards')).getDirectoryHandle('테스트')
    const file = await work.getFileHandle(name)
    const original = await (await file.getFile()).text()
    const writer = await file.createWritable()
    await writer.write(original + text)
    await writer.close()
  }, { text: imported, name: workFilename })
  await page.reload()
  const editor = page.getByRole('textbox', { name: '본문', exact: true })
  await expect(editor.locator('strong')).toHaveText('강조 문장')
  await expect(editor.locator('.rich-raw').first()).not.toHaveAttribute('open', '')
  await expect(editor).toHaveCount(1)
  await expect(detail.getByRole('button', { name: '블록 삭제' })).toHaveCount(0)
  await expect(detail.getByRole('button', { name: '블록 추가' })).toHaveCount(0)
  async function command(name: string) {
    await editor.locator(':scope > p').last().click()
    await page.keyboard.press('/')
    await page.keyboard.insertText(name)
    await expect(page.getByRole('option', { name, exact: true })).toBeVisible()
    await page.keyboard.press('Enter')
  }

  for (const marker of ['-', '*']) {
    await editor.locator(':scope > p').last().click()
    await page.keyboard.type(marker + ' ')
    await page.keyboard.insertText(marker + ' 첫 항목')
    await page.keyboard.press('Enter')
    await page.keyboard.insertText(marker + ' 다음 항목')
    await page.keyboard.press('Tab')
    await expect(editor.locator('ul ul li').filter({ hasText: marker + ' 다음 항목' })).toBeVisible()
  }
  await command('제목')
  await page.keyboard.insertText('업무 개요')
  await expect(editor.getByRole('heading', { name: '업무 개요' })).toBeVisible()
  await command('표')
  const table = editor.locator('.rich-table').last()
  await expect(table.locator('td')).toHaveCount(9)
  await page.keyboard.insertText('이름')
  await page.keyboard.press('Tab')
  await page.keyboard.insertText('값 | 비고')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.insertText('두 번째 줄')
  await page.keyboard.press('Tab')
  await table.getByText('＋ 행 추가').click()
  await table.getByText('＋ 열 추가').click()
  await expect(table.locator('td')).toHaveCount(16)
  await table.getByText('열 삭제').click()
  await expect(table.locator('td')).toHaveCount(12)
  await command('콜아웃')
  await editor.locator('.rich-callout p').click()
  await page.keyboard.insertText('첫 줄')
  await expect(editor.locator('.rich-callout')).toContainText('첫 줄')
  await command('인용')
  await page.keyboard.insertText('인용문')
  await expect(editor.locator('blockquote')).toHaveText('인용문')
  await command('코드')
  const language = editor.getByRole('button', { name: '코드 언어' })
  await language.click()
  await page.getByRole('option', { name: 'Python', exact: true }).click()
  await expect(language).toHaveText('Python')
  await language.click()
  await page.getByLabel('언어 검색').fill('js')
  await page.keyboard.press('Enter')
  await expect(language).toHaveText('JavaScript')
  await editor.locator('.rich-code code').click()
  await page.keyboard.insertText("const path = '/foo/bar'")
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('console.log(path)')
  await expect(editor.locator('.rich-code code')).toContainText('console.log(path)')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await command('체크리스트')
  await page.keyboard.insertText('확인 완료')
  await editor.getByRole('checkbox', { name: '체크 항목 완료' }).check()
  await expect(editor).not.toContainText('[!NOTE]')
  await expect(editor).not.toContainText('```')

  await page.evaluate(async name => {
    const root = await navigator.storage.getDirectory()
    const attachments = await root.getDirectoryHandle('attachments')
    const files = [[name, '첫 번째 첨부'], ['한글 파일 (초안) (2).txt', '두 번째 첨부']]
    for (const [filename, contents] of files) {
      const file = await attachments.getFileHandle(filename, { create: true })
      const writer = await file.createWritable()
      await writer.write(contents)
      await writer.close()
    }
  }, filename)
  await command('파일 경로')
  await page.getByLabel('파일 이름 검색').fill('초안')
  await page.getByRole('option', { name: attachmentTitle, exact: true }).click()
  await expect(editor.getByRole('link', { name: attachmentTitle, exact: true })).toBeVisible()

  const imageName = '프로젝트 그림.png'
  const [imageChooser] = await Promise.all([page.waitForEvent('filechooser'), command('이미지 첨부')])
  await imageChooser.setFiles({
    name: imageName, mimeType: 'image/png',
    buffer: await readFile(new URL('../public/icon-192.png', import.meta.url)),
  })
  const inlineImage = editor.getByRole('img', { name: imageName })
  await expect(inlineImage).toBeVisible()
  expect(await inlineImage.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(192)

  const svgName = '도형.svg'
  await editor.locator(':scope > p').last().click()
  await page.keyboard.press('/')
  const [svgChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('option', { name: '이미지 첨부' }).click(),
  ])
  expect(await svgChooser.element().getAttribute('accept')).toContain('image/svg+xml')
  await svgChooser.setFiles({
    name: svgName, mimeType: 'application/xml',
    buffer: await readFile(new URL('../public/icon.svg', import.meta.url)),
  })
  const svgImage = editor.getByRole('img', { name: svgName })
  await expect(svgImage).toBeVisible()
  expect((await svgImage.boundingBox())!.width).toBeGreaterThan(100)
  await svgImage.click()
  const svgDialog = page.getByRole('dialog', { name: '첨부 미리보기' })
  const enlarged = svgDialog.getByRole('img', { name: svgName })
  await expect(enlarged).toBeVisible()
  expect((await enlarged.boundingBox())!.height).toBeGreaterThan(100)
  await svgDialog.getByRole('button', { name: '닫기' }).click()

  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const folder = await root.getDirectoryHandle('참고', { create: true })
    const file = await folder.getFileHandle('기획 메모.txt', { create: true })
    const writer = await file.createWritable()
    await writer.write('선택한 폴더의 파일')
    await writer.close()
    const numbered = await folder.getFileHandle('0042.md', { create: true })
    const numberedWriter = await numbered.createWritable()
    await numberedWriter.write('---\ntitle: 설계 회의 기록\n---\n회의 내용')
    await numberedWriter.close()
  })
  await command('파일 경로')
  const search = page.getByRole('combobox', { name: '파일 이름 검색' })
  await search.fill('기획 메모')
  await expect(page.getByRole('listbox', { name: '저장 폴더 파일' }).getByRole('option')).toHaveText('기획 메모참고/')
  await search.press('Enter')
  await expect(editor.getByRole('link', { name: '기획 메모', exact: true })).toBeVisible()
  await command('파일 경로')
  await search.fill('설계 회의 기록')
  const titleOption = page.getByRole('option', { name: '설계 회의 기록', exact: true })
  await expect(titleOption).toHaveText('설계 회의 기록참고/')
  await titleOption.click()
  await expect(editor.getByRole('link', { name: '설계 회의 기록', exact: true })).toBeVisible()
  await expect(detail.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible()
  const files = await disk(page)
  const path = defaultWorkPath
  expect(decodeURI(new URL(page.url()).hash)).toBe('#/업무/0001/테스트')
  expect(files['attachments/' + filename]).toBe('첫 번째 첨부')
  expect(files['attachments/한글 파일 (초안) (2).txt']).toBe('두 번째 첨부')
  const [, yaml, body] = files[path].split(/^---\n/m)
  const frontmatter = parse(yaml)
  expect(frontmatter).toMatchObject({ title, status: 'backlog', id: expect.any(String) })
  expect(body).toContain('> [!NOTE] 참고\n> 첫 줄')
  expect(body).toContain('## 업무 개요')
  expect(body).toContain(imported)
  expect(body).toContain('- [x] 확인 완료')
  expect(body).toContain('> 인용문')
  expect(body).toContain("```javascript\nconst path = '/foo/bar'\nconsole.log(path)\n```")
  expect(body).toContain('[한글 파일 (초안)](../../attachments/%ED%95%9C%EA%B8%80%20%ED%8C%8C%EC%9D%BC%20%28%EC%B4%88%EC%95%88%29.txt)')
  expect(body).toContain('![프로젝트 그림.png](../../attachments/' + encodeURIComponent(imageName) + ')')
  expect(body).toContain('[기획 메모](../../' + encodeURIComponent('참고') + '/' + encodeURIComponent('기획 메모.txt') + ')')
  expect(body).toContain('[설계 회의 기록](../../' + encodeURIComponent('참고') + '/0042.md)')

  await detail.getByRole('button', { name: '업무 목록', exact: true }).click()
  await page.getByRole('button', { name: '보드 보기', exact: true }).click()
  await page.getByRole('region', { name: '막힘', exact: true }).getByRole('button', { name: '막힘 업무 추가' }).click()
  await page.getByLabel('업무 제목').fill('승인 대기')
  await expect(detail.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible()
  expect((await disk(page))[secondWorkPath]).toContain('status: blocked')
  await detail.getByRole('button', { name: '보드', exact: true }).click()
  await page.getByRole('button', { name: '목록 보기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '테스트', exact: true })).toBeVisible()
  const workList = page.getByRole('table', { name: '업무 목록' })
  await expect(workList.getByRole('columnheader')).toHaveText(['번호', '제목', '상태', '시작일', '마감일', '수정일'])
  await expect(workList.getByRole('row').filter({ hasText: title })).toContainText('#0001')
  await expect(workList.getByRole('row').filter({ hasText: '승인 대기' })).toContainText('막힘')
  await page.getByRole('button', { name: '보드 보기', exact: true }).click()
  const trigger = page.getByRole('button', { name: title + ' 상태 변경', exact: true })
  await expect(trigger.locator('.status-dot')).toHaveCSS('background-color', 'rgb(23, 23, 26)')
  await trigger.click()
  const statusMenu = page.getByRole('menu', { name: '카드 상태' })
  await expect(statusMenu.getByRole('menuitemradio', { name: '백로그' })).toBeChecked()
  await statusMenu.getByRole('menuitemradio', { name: '할 일' }).click()
  const todo = page.getByRole('region', { name: '할 일', exact: true })
  const card = todo.locator('.card-open').filter({ hasText: title })
  await expect(card).toBeVisible()
  await expect.poll(async () => (await disk(page))[path]).toContain('status: todo')
  const doing = page.getByRole('region', { name: '진행 중', exact: true })
  await card.dragTo(doing)
  await expect(doing.locator('.card-open').filter({ hasText: title })).toBeVisible()
  await expect(trigger.locator('.status-dot')).toHaveCSS('background-color', 'rgb(40, 104, 199)')
  const toast = page.locator('.toast-region')
  await expect(toast).toHaveText('업무를 ‘진행 중’ 상태로 변경했습니다.')
  const toastPosition = await toast.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return { centerOffset: rect.left + rect.width / 2 - window.innerWidth / 2, bottomGap: window.innerHeight - rect.bottom }
  })
  expect(Math.abs(toastPosition.centerOffset)).toBeLessThan(1)
  expect(toastPosition.bottomGap).toBeGreaterThanOrEqual(16)
  await expect.poll(async () => (await disk(page))[path]).toContain('status: doing')

  await page.reload()
  await page.locator('.sidebar').getByRole('button', { name: '테스트', exact: true }).click()
  await page.getByRole('button', { name: '목록 보기', exact: true }).click()
  const movedRow = workList.getByRole('row').filter({ hasText: title })
  await expect(movedRow).toContainText('진행 중')
  await movedRow.getByRole('button', { name: title, exact: true }).press('Enter')
  await page.reload()
  await expect(page.getByLabel('업무 제목')).toHaveValue(title)
  await expect(editor.getByRole('heading', { name: '업무 개요' })).toBeVisible()
  for (const marker of ['-', '*']) {
    await expect(editor.locator('li > p').filter({ hasText: marker + ' 첫 항목' })).toBeVisible()
    await expect(editor.locator('ul ul li').filter({ hasText: marker + ' 다음 항목' })).toBeVisible()
  }
  await expect(editor.locator('.rich-callout')).toContainText('첫 줄')
  await expect(editor.locator('blockquote')).toHaveText('인용문')
  await expect(language).toHaveText('JavaScript')
  await expect(editor.locator('.rich-code .hljs-keyword')).toHaveText('const')
  await expect(editor.getByRole('checkbox', { name: '체크 항목 완료' })).toBeChecked()
  await expect(table.locator('td')).toHaveCount(12)
  await expect(table.locator('td').first()).toHaveText('이름')
  await expect(table.locator('td').nth(1)).toContainText('값 | 비고')
  await expect(table.locator('td').nth(1).locator('br')).toHaveCount(1)
  await expect(svgImage).toBeVisible()
  await expect(inlineImage).toBeVisible()
  await editor.getByRole('link', { name: attachmentTitle, exact: true }).first().click()
  const preview = page.getByRole('dialog', { name: '첨부 미리보기' })
  await expect(preview).toContainText('첫 번째 첨부')
  const downloaded = page.waitForEvent('download')
  await preview.getByRole('button', { name: '다운로드' }).click()
  expect((await downloaded).suggestedFilename()).toBe(filename)
  await preview.getByRole('button', { name: '닫기' }).click()

  await page.getByRole('combobox', { name: '상태', exact: true }).selectOption('done')
  await expect(detail.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible()
  await expect(toast).toHaveText('업무를 ‘완료’ 상태로 변경했습니다.')
  const [, movedYaml, movedBody] = (await disk(page))[path].split(/^---\n/m)
  expect(parse(movedYaml).status).toBe('done')
  expect(movedBody).toBe(body)

  await detail.getByRole('button', { name: '업무 목록', exact: true }).click()
  await workList.getByRole('button', { name: '승인 대기', exact: true }).click()
  const deleteButton = detail.getByRole('button', { name: '문서 삭제' })
  page.once('dialog', dialog => dialog.dismiss())
  await deleteButton.click()
  await expect(detail).toBeVisible()
  expect((await disk(page))[secondWorkPath]).toContain('승인 대기')
  page.once('dialog', dialog => dialog.accept())
  await deleteButton.click()
  await expect(toast).toHaveText('문서를 삭제했습니다.')
  await expect(workList.getByRole('button', { name: '승인 대기', exact: true })).toHaveCount(0)
  const afterDelete = await disk(page)
  expect(afterDelete[secondWorkPath]).toBeUndefined()
  expect(afterDelete['attachments/' + filename]).toBe('첫 번째 첨부')
  await workList.getByRole('button', { name: title, exact: true }).click()

  await page.evaluate(async name => {
    const root = await navigator.storage.getDirectory()
    const work = await (await root.getDirectoryHandle('cards')).getDirectoryHandle('테스트')
    const file = await work.getFileHandle(name)
    const contents = await (await file.getFile()).text()
    const writer = await file.createWritable()
    await writer.write(contents + '\n\n외부에서 추가됨')
    await writer.close()
  }, workFilename)
  await page.getByLabel('업무 제목').fill('작성 중인 내용')
  await expect(page.getByRole('alert')).toContainText('디스크에서 카드 파일이 변경')
  await expect(page.getByLabel('업무 제목')).toHaveValue('작성 중인 내용')
  await expect(detail.getByRole('button', { name: '다시 저장' })).toBeEnabled()
  const settings = page.getByRole('button', { name: '설정', exact: true })
  page.once('dialog', dialog => dialog.dismiss())
  await settings.click()
  await expect(detail).toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  await settings.click()
  const beforeDisconnect = await disk(page)
  await page.getByRole('button', { name: '연결 해제' }).click()
  await expect(page.getByText('기존 파일은 그대로 유지됩니다.', { exact: false })).toBeVisible()
  expect(await disk(page)).toEqual(beforeDisconnect)
  await page.reload()
  await expect(page.getByRole('button', { name: '저장 폴더 연결' })).toBeVisible()
  expect(errors).toEqual([])
  expect(external).toEqual([])
})

test('폴더 선택 취소와 만료된 권한을 처리한다', async ({ page }) => {
  await page.addInitScript(() => {
    const prototype = FileSystemHandle.prototype
    prototype.queryPermission = async () => 'prompt'
    prototype.requestPermission = async () => {
      if (!sessionStorage.getItem('requested')) {
        sessionStorage.setItem('requested', 'yes')
        return 'denied'
      }
      return 'granted'
    }
    window.showDirectoryPicker = async () => {
      if (!sessionStorage.getItem('picked')) {
        sessionStorage.setItem('picked', 'yes')
        throw new DOMException('Cancelled', 'AbortError')
      }
      return navigator.storage.getDirectory()
    }
  })
  await page.goto('/')
  const connect = page.getByRole('button', { name: '저장 폴더 연결' })
  await connect.click()
  await expect(page.getByText('폴더 선택이 취소되었습니다.')).toBeVisible()
  await connect.click()
  const defaultProject = page.getByRole('button', { name: '새 프로젝트', exact: true })
  await expect(defaultProject).toBeEnabled()
  await expect(page.locator('.toast-region')).toHaveText('저장 폴더를 연결했습니다.')
  await page.reload()
  const reconnect = page.getByRole('button', { name: '다시 연결' })
  await expect(defaultProject).toHaveCount(0)
  await reconnect.click()
  await expect(page.getByRole('alert')).toContainText('폴더 권한이 거부되었습니다.')
  await reconnect.click()
  await expect(defaultProject).toBeEnabled()
  await expect(page.locator('.toast-region')).toHaveText('저장 폴더를 연결했습니다.')
})

test('카테고리와 하위 폴더에서 독립적인 보드와 공용 첨부를 사용한다', async ({ page }) => {
  await page.addInitScript(() => {
    FileSystemHandle.prototype.queryPermission = async () => 'granted'
    window.showDirectoryPicker = async () => navigator.storage.getDirectory()
  })
  await page.goto('/')
  await page.getByRole('button', { name: '저장 폴더 연결' }).click()

  const addCategory = page.getByRole('button', { name: '프로젝트 추가', exact: true })
  const folderName = page.getByRole('textbox', { name: '폴더 이름' })
  await addCategory.click()
  await folderName.fill('개인 프로젝트')
  await folderName.press('Enter')
  await expect(page.getByRole('heading', { name: '개인 프로젝트' })).toBeVisible()
  await addCategory.click()
  await folderName.fill('개인 프로젝트')
  await folderName.press('Enter')
  await expect(page.getByRole('alert')).toContainText('같은 이름')
  await folderName.press('Escape')

  await page.getByRole('button', { name: '새 업무' }).click()
  await page.getByRole('textbox', { name: '업무 제목' }).fill('상위 프로젝트 업무')
  await expect(page.getByText('저장 완료')).toBeVisible()
  const parentUrl = page.url()
  expect(decodeURI(new URL(parentUrl).hash)).toBe('#/업무/0001/개인 프로젝트')
  expect((await disk(page))['cards/개인 프로젝트/개인 프로젝트-0001-상위 프로젝트 업무.md']).toContain('상위 프로젝트 업무')
  await page.getByRole('region', { name: '업무 상세' }).getByRole('button', { name: '보드', exact: true }).click()

  await page.getByRole('button', { name: '개인 프로젝트 하위 폴더 추가' }).click()
  await folderName.fill('설계')
  await folderName.press('Enter')
  await expect(page.getByRole('heading', { name: '설계' })).toBeVisible()

  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const cards = await root.getDirectoryHandle('cards')
    const project = await (await cards.getDirectoryHandle('개인 프로젝트')).getDirectoryHandle('설계')
    const attachments = await root.getDirectoryHandle('attachments')
    const file = await (await attachments.getFileHandle('참고.txt', { create: true })).createWritable()
    await file.write('공용 자료')
    await file.close()
    const legacy = await (await project.getFileHandle('old-task.md', { create: true })).createWritable()
    await legacy.write('---\nid: old-task\ntitle: 기존 업무\nstatus: todo\ncreatedAt: "2026-12-12"\nupdatedAt: "2026-12-12"\n---\n[참고](../../../attachments/%EC%B0%B8%EA%B3%A0.txt)\n')
    await legacy.close()
  })
  await page.getByRole('button', { name: '홈', exact: true }).click()
  await page.getByRole('button', { name: '설계', exact: true }).click()
  await page.locator('.card-open').filter({ hasText: '기존 업무' }).click()
  await expect(page.getByRole('region', { name: '업무 상세' })).toBeVisible()
  await page.getByRole('textbox', { name: '업무 제목' }).fill('기존 업무 편집')
  await expect(page.getByText('저장 완료')).toBeVisible()
  const legacyUrl = page.url()
  await page.reload()
  await expect(page.getByRole('textbox', { name: '업무 제목' })).toHaveValue('기존 업무 편집')
  expect(page.url()).toBe(legacyUrl)
  await page.getByRole('link', { name: '참고', exact: true }).click()
  const preview = page.getByRole('dialog', { name: '첨부 미리보기' })
  await expect(preview).toContainText('공용 자료')
  await preview.getByRole('button', { name: '닫기' }).click()
  await page.getByRole('button', { name: '업무 목록', exact: true }).click()
  await expect(page.getByRole('table', { name: '업무 목록' }).getByRole('button', { name: '기존 업무 편집' })).toBeVisible()

  await page.getByRole('button', { name: '새 업무' }).click()
  expect(decodeURI(new URL(page.url()).hash)).toBe('#/업무/new/개인 프로젝트/설계')
  await page.getByRole('textbox', { name: '업무 제목' }).fill('구조 검토')
  const editor = page.getByRole('textbox', { name: '본문', exact: true })
  await editor.press('/')
  await page.keyboard.insertText('파일 경로')
  await page.getByRole('option', { name: '파일 경로', exact: true }).click()
  await page.getByRole('option', { name: '참고', exact: true }).click()
  await expect(editor.getByRole('link', { name: '참고', exact: true })).toBeVisible()
  await expect(page.getByText('저장 완료')).toBeVisible()
  const source = (await disk(page))['cards/개인 프로젝트/설계/설계-0001-구조 검토.md']
  expect(parse(source.split(/^---\n/m)[1])).toMatchObject({ title: '구조 검토', projectPath: ['개인 프로젝트', '설계'] })
  expect(source).toContain('../../../attachments/%EC%B0%B8%EA%B3%A0.txt')
  const childUrl = page.url()
  expect(decodeURI(new URL(childUrl).hash)).toBe('#/업무/0001/개인 프로젝트/설계')
  await page.goto(parentUrl)
  await expect(page.getByRole('textbox', { name: '업무 제목' })).toHaveValue('상위 프로젝트 업무')
  await page.goto(childUrl)
  await expect(await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    return (await Array.fromAsync(root.values())).some(entry => entry.name === '업무')
  })).toBe(false)

  await page.reload()
  await expect(page.getByRole('textbox', { name: '업무 제목' })).toHaveValue('구조 검토')
  await page.getByRole('button', { name: '업무 목록', exact: true }).click()
  await expect(page.getByRole('heading', { name: '설계', exact: true })).toBeVisible()
  await expect(page.getByRole('table', { name: '업무 목록' }).getByRole('button', { name: '구조 검토' })).toBeVisible()
  await page.getByRole('button', { name: '홈', exact: true }).click()
  await page.locator('.sidebar').getByRole('button', { name: '개인 프로젝트', exact: true }).click()
  await expect(page.getByRole('button', { name: /구조 검토/ })).toHaveCount(0)

  await page.reload()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '사이드바 열기' }).click()
  await page.getByRole('button', { name: '개인 프로젝트 하위 폴더 펼치기' }).click()
  await page.getByRole('button', { name: '설계', exact: true }).click()
  await page.locator('.card-open').filter({ hasText: '구조 검토' }).click()
  await editor.getByRole('link', { name: '참고', exact: true }).click()
  await expect(preview).toContainText('공용 자료')
  await preview.getByRole('button', { name: '닫기' }).click()
  await page.getByRole('region', { name: '업무 상세' }).getByRole('button', { name: '보드', exact: true }).click()
  await page.getByRole('heading', { name: '설계', exact: true }).getByRole('button').dblclick()
  await page.getByRole('textbox', { name: '프로젝트 이름' }).fill('설계 개정')
  await expect(page.getByRole('heading', { name: '설계 개정', exact: true })).toBeVisible()
  await expect(page.getByText('프로젝트 이름을 변경했습니다.')).toBeVisible()
  const renamed = await disk(page)
  expect(renamed['cards/개인 프로젝트/설계/설계-0001-구조 검토.md']).toBeUndefined()
  expect(renamed['cards/개인 프로젝트/설계 개정/설계-0001-구조 검토.md']).toContain('구조 검토')
  expect(renamed['cards/개인 프로젝트/설계 개정/old-task.md']).toContain('기존 업무 편집')

  await page.setViewportSize({ width: 1200, height: 800 })
  await page.getByRole('navigation', { name: '작업공간' }).getByRole('button', { name: '개인 프로젝트', exact: true }).click()
  const deleteProject = page.getByRole('button', { name: '프로젝트 삭제', exact: true })
  await expect(deleteProject).toHaveCount(0)
  await page.getByRole('button', { name: '프로젝트 설정', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '프로젝트 설정' })).toBeVisible()
  page.once('dialog', dialog => dialog.dismiss())
  await deleteProject.click()
  await expect(deleteProject).toBeVisible()
  await expect(page.locator('.project-settings header p')).toHaveText('개인 프로젝트')
  page.once('dialog', dialog => dialog.accept())
  await deleteProject.click()
  await expect(page.getByRole('heading', { name: '홈', exact: true })).toBeVisible()
  await expect(page.getByText('프로젝트를 삭제했습니다.')).toBeVisible()
  const afterDelete = await disk(page)
  expect(Object.keys(afterDelete).some(path => path.startsWith('cards/개인 프로젝트/'))).toBe(false)
  expect(afterDelete['attachments/참고.txt']).toBe('공용 자료')
})

test('자동 저장이 진행되는 동안 새로 입력한 내용도 저장한다', async ({ page }) => {
  await page.addInitScript(() => {
    FileSystemHandle.prototype.queryPermission = async () => 'granted'
    window.showDirectoryPicker = async () => navigator.storage.getDirectory()
    const close = FileSystemWritableFileStream.prototype.close
    FileSystemWritableFileStream.prototype.close = async function () {
      if (sessionStorage.getItem('hold-next-save')) {
        sessionStorage.removeItem('hold-next-save')
        sessionStorage.setItem('write-is-paused', 'yes')
        await new Promise<void>(resolve => {
          window.addEventListener('release-save', () => resolve(), { once: true })
        })
      }
      return close.call(this)
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: '저장 폴더 연결' }).click()
  await createProject(page)
  await page.getByRole('button', { name: '새 업무' }).click()
  await page.evaluate(() => sessionStorage.setItem('hold-next-save', 'yes'))
  const title = page.getByLabel('업무 제목')
  await title.fill('첫 번째 제목')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('write-is-paused'))).toBe('yes')
  await title.fill('마지막 제목')
  const editor = page.getByRole('textbox', { name: '본문', exact: true })
  await editor.fill('저장 중에 추가한 본문')
  await page.evaluate(() => window.dispatchEvent(new Event('release-save')))
  await expect(page.getByText('저장 완료', { exact: true })).toBeVisible()
  const files = await disk(page)
  expect(Object.keys(files)).toEqual([renamedWorkPath])
  expect(files[renamedWorkPath]).toContain('title: 마지막 제목')
  expect(files[renamedWorkPath]).toContain('저장 중에 추가한 본문')

  await editor.press('End')
  await editor.press('Enter')
  await page.keyboard.insertText('다음 문단')
  await expect(editor.locator('p')).toHaveText(['저장 중에 추가한 본문', '다음 문단'])
  await expect(page.getByText('저장 완료', { exact: true })).toBeVisible()
  expect((await disk(page))[renamedWorkPath]).toContain('저장 중에 추가한 본문\n\n다음 문단')

  for (const [marker, tag] of [['### ', 'h3'], ['## ', 'h2']]) {
    await page.keyboard.press('Enter')
    await page.keyboard.insertText(marker)
    await page.keyboard.insertText('제목')
    await expect(editor.locator(tag)).toHaveText('제목')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Backspace')
    await expect(editor.locator(tag)).toHaveText('')
    await page.keyboard.press('Backspace')
    await expect(editor.locator(tag)).toHaveCount(0)
    await page.keyboard.insertText('일반 문단')
    await expect(editor.locator('p').filter({ hasText: '일반 문단' })).toHaveCount(tag === 'h3' ? 1 : 2)
  }
  await expect(page.getByText('저장 완료', { exact: true })).toBeVisible()
  expect((await disk(page))[renamedWorkPath]).not.toMatch(/^#{2,3}\s*$/m)
})
