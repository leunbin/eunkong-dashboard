import type { ReviewThread } from './reviews'

export const statuses = ['backlog', 'todo', 'doing', 'blocked', 'done'] as const
export type Status = typeof statuses[number]
export const statusLabels: Record<Status, string> = { backlog: '백로그', todo: '할 일', doing: '진행 중', blocked: '막힘', done: '완료' }
export type Card = {
  id: string
  title: string
  status: Status
  startDate: string
  dueDate?: string
  createdAt: string
  updatedAt: string
  body: string
  source: string | null
  issueUrl?: string
  reviewNotes?: string
  githubReviews?: ReviewThread[]
  workNumber?: string
  workFilename?: string
  legacyWork?: boolean
  projectPath?: string[]
}
export type Vault = {
  root: FileSystemDirectoryHandle
  cards: FileSystemDirectoryHandle
  attachments: FileSystemDirectoryHandle
}

export class ConflictError extends Error {
  constructor() {
    super('디스크에서 카드 파일이 변경되었거나 이동되었습니다. 작성 중인 내용은 유지됩니다.')
  }
}

export type Category = {
  path: string[]
  directory: FileSystemDirectoryHandle
  children: Category[]
}
