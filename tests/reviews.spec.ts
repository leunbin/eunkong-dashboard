import { expect, test } from '@playwright/test'
import { changePR, readThreads } from '../src/storage/reviews'

test('PR 변경 시 이전 댓글을 제거하고 기존 업무에서도 현재 PR만 읽는다', () => {
  const old = { url: 'https://github.com/example/app/pull/1', entries: [{
    id: 'discussion_r-11', author: 'kim', time: '2026-01-01T00:00:00Z',
    body: '이전 댓글', path: 'app.ts', line: 2,
  }] }
  const next = { url: 'https://github.com/example/app/pull/2', entries: [] }
  expect(changePR([old], next.url)).toEqual([next])
  expect(changePR([old], old.url)).toEqual([old])
  expect(readThreads([next, old])).toEqual([next])
  const detached = changePR([old])
  expect(readThreads(detached)).toEqual([{ ...old, detached: true }])
  expect(changePR(detached, next.url)).toEqual([next])
})
