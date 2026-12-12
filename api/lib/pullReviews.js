// A PR can have review summaries, inline comments and conversation comments.
export async function pullReviews(github, number) {
  const pr = '/pulls/' + number
  const rows = new Map()
  async function collect(path, kind) {
    for (let page = 1; page <= 20; page++) {
      const items = await github(path + '?per_page=100&page=' + page)
      if (!Array.isArray(items)) throw new Error('Invalid GitHub response')
      for (const item of items) {
        if (item.state === 'PENDING' || !item.body?.trim()) continue
        const id = kind + '-' + item.id
        rows.set(id, {
          id, author: item.user?.login || 'GitHub', time: item.submitted_at || item.created_at,
          body: item.body, path: item.path ?? '', line: item.line ?? item.original_line ?? null,
        })
      }
      if (items.length < 100) return
    }
    throw Object.assign(new Error('Too many comments'), { status: 413 })
  }
  await Promise.all([
    collect(pr + '/reviews', 'pullrequestreview'),
    collect(pr + '/comments', 'discussion_r'),
    collect('/issues/' + number + '/comments', 'issuecomment'),
  ])
  const entries = [...rows.values()].sort((a, b) => b.time.localeCompare(a.time) || a.id.localeCompare(b.id))
  if (Buffer.byteLength(JSON.stringify(entries)) > 1500000)
    throw Object.assign(new Error('Reviews too large'), { status: 413 })
  return entries
}
