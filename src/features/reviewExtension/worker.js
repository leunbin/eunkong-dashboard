// This function runs in an isolated world, only in the newly created ChatGPT tab.
async function submitReview(url, text) {
  const wait = () => new Promise(resolve => setTimeout(resolve, 150))
  const sameChat = () => location.origin + location.pathname.replace(/\/$/, '') === url
  const messages = () => document.querySelectorAll('[data-message-author-role="user"]')
  const normalize = value => value.replace(/\s+/g, ' ').trim()
  const composer = () => document.querySelector('#prompt-textarea[contenteditable="true"]')
  const busy = () => document.querySelector('[data-testid="stop-button"], [data-testid="remove-attachment-button"]')
  for (let i = 0; i < 65; i++) {
    if (!sameChat()) return 'blocked'
    const input = composer()
    if (!input || !input.offsetWidth || !messages().length) {
      await wait()
      continue
    }
    if (busy() || input.textContent.trim()) return 'blocked'
    input.focus()
    if (!sameChat() || composer() !== input || document.activeElement !== input || input.textContent.trim()) return 'blocked'
    document.execCommand('insertText', false, text)
    for (let j = 0; j < 25; j++) {
      await wait()
      if (!sameChat() || busy() || composer() !== input || normalize(input.innerText) !== normalize(text)) return 'blocked'
      const send = document.querySelector('button[data-testid="send-button"]')
      if (!send || send.disabled || !send.offsetWidth) continue
      const previous = new Set(messages())
      send.click()
      for (let k = 0; k < 35; k++) {
        await wait()
        if (!sameChat()) break
        const last = Array.from(messages()).at(-1)
        if (last && !previous.has(last) && normalize(last.innerText) === normalize(text)) return 'sent'
      }
      return 'unknown'
    }
    return 'blocked'
  }
  return 'blocked'
}

const running = new Set()
async function openChat({ url, text }) {
  if (!/^https:\/\/chatgpt\.com\/(?:g\/[\w-]+\/)?c\/[\w-]+$/.test(url) ||
      typeof text !== 'string' || !text.includes('https://github.com/') || running.has(url)) return 'blocked'
  running.add(url)
  try {
    const tab = await chrome.tabs.create({ url })
    for (let i = 0; i < 60; i++) {
      await new Promise(resolve => setTimeout(resolve, 200))
      const current = await chrome.tabs.get(tab.id)
      if (current.status !== 'complete') continue
      if (!current.url || new URL(current.url).pathname.replace(/\/$/, '') !== new URL(url).pathname) return 'blocked'
      const [response] = await chrome.scripting.executeScript({
        target: { tabId: tab.id }, func: submitReview, args: [url, text],
      })
      return response?.result ?? 'unknown'
    }
    return 'blocked'
  } finally {
    running.delete(url)
  }
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (sender.origin !== DASHBOARD_ORIGIN || sender.frameId !== 0 || !sender.tab) return
  openChat(request).then(respond, () => respond('unknown'))
  return true
})
