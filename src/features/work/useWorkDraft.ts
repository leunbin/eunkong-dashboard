import { localDay } from '../../storage/dates'
import { useEffect, useEffectEvent } from 'react'
import type { Card, Status } from '../../storage/types'

export type Draft = { card: Card; initialStatus: Status; text: string }

export function useWorkDraft(
  draft: Draft | undefined,
  existing: Card | undefined,
  projectDepth: number,
  canSave: boolean,
  save: () => Promise<void>,
) {
  const relativeRoot = draft?.card.legacyWork ? (draft.card.workFilename ? '../' : '../../')
    : '../'.repeat((projectDepth) + 1)
  const body = draft?.text ?? ''
  const title = draft?.card.title.trim() || '제목 없음'
  const dirty = !!draft && (existing
    ? existing.title !== title || existing.status !== draft.card.status || existing.body !== body ||
      existing.issueUrl !== draft.card.issueUrl || existing.githubReviews !== draft.card.githubReviews || existing.reviewNotes !== draft.card.reviewNotes || existing.startDate !== draft.card.startDate || existing.dueDate !== draft.card.dueDate
    : Boolean(draft.card.title.trim() || body.trim() || draft.card.status !== draft.initialStatus ||
      draft.card.issueUrl || draft.card.githubReviews || draft.card.reviewNotes || draft.card.dueDate || draft.card.startDate !== localDay(new Date(draft.card.createdAt))))
  const pending = dirty && canSave
  const autoSave = useEffectEvent(() => { void save() })

  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(autoSave, 500)
    return () => window.clearTimeout(timer)
  }, [pending, draft?.card.id])

  return { body, title, dirty, relativeRoot }
}
