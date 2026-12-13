const running = new Set()
async function openChat({ url, text }) {
  if (!/^https:\/\/chatgpt\.com\/(?:g\/[\w-]+\/)?c\/[\w-]+$/.test(url) ||
      typeof text !== 'string' || !text.includes('https://github.com/') || running.has(url)) return 'blocked'
  running.add(url)
  try {
    const tab = await chrome.tabs.create({ url })
    for (let i = 0; i < 60; i++) {
      await new Promise(resolve => setTimeout(resolve, 200))
      // Retry only the readiness probe. A lost reply must never send a second review.
      const ready = await chrome.tabs.sendMessage(tab.id, { type: 'ready' }, { frameId: 0 }).catch(() => null)
      if (ready !== 'ready') continue
      return await chrome.tabs.sendMessage(tab.id, { type: 'review', url, text }, { frameId: 0 })
    }
    return 'connection'
  } finally {
    running.delete(url)
  }
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (sender.origin !== DASHBOARD_ORIGIN || sender.frameId !== 0 || !sender.tab) return
  openChat(request).then(respond, () => respond('unknown'))
  return true
})
