import { categoryKey } from '../../storage/categories'
import { readCards, readWork } from '../../storage/cards'
import type { Card, Category, Vault } from '../../storage/types'
import type { DocumentRoute } from '../../app/documentRoute'

export function findProject(categories: Category[], path: string[]) {
  let category: Category | undefined
  for (const name of path) {
    category = categories.find(item => item.directory.name === name)
    if (!category) return
    categories = category.children
  }
  return category
}

export function* projectFolders(categories: Category[]): Generator<Category> {
  for (const category of categories) {
    yield category
    yield* projectFolders(category.children)
  }
}

export async function readProject(root: Vault, categories: Category[], category?: Category, route?: DocumentRoute) {
  const oldWork = await readWork(root)
  let next = route ? findProject(categories, route.path) : category
  let vault = next ? { ...root, cards: next.directory } : root
  let local = await readCards(vault)
  let numbered: Card | undefined

  if (route?.kind === 'number' && (!route.path.length || next)) {
    const key = categoryKey(route.path)
    numbered = local.cards.find(card => card.workNumber === route.number)
      ?? oldWork.cards.find(card => card.workNumber === route.number && categoryKey(card.projectPath ?? []) === key)

    // Keep old links without a project path usable when the number has a single match.
    if (!numbered && !route.path.length) {
      const matches: { card: Card; category: Category; result: typeof local }[] = []
      for (const candidate of projectFolders(categories)) {
        const scoped = { ...root, cards: candidate.directory }
        const result = await readCards(scoped)
        const match = result.cards.find(card => card.workNumber === route.number)
          ?? oldWork.cards.find(card => card.workNumber === route.number && categoryKey(card.projectPath ?? []) === categoryKey(candidate.path))
        if (match) matches.push({ card: match, category: candidate, result })
        if (matches.length > 1) break
      }
      if (matches.length === 1) {
        const match = matches[0]
        numbered = match.card
        next = match.category
        vault = { ...root, cards: next.directory }
        local = match.result
      }
    }
  }

  const key = categoryKey(next?.path ?? [])
  const cards = [...local.cards.map(card => card.workFilename ? { ...card, projectPath: next?.path } : card),
    ...oldWork.cards.filter(card => card === numbered || categoryKey(card.projectPath ?? []) === key)]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const document = (numbered && cards.find(card => card.id === numbered.id)) ?? (route?.kind === 'legacy' && (!route.path.length || next)
    ? local.cards.find(card => card.id === route.id) : undefined)
  return { vault, cards, unreadable: local.unreadable + oldWork.unreadable, category: next, document }
}
