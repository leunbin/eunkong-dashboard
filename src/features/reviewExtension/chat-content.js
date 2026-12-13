// The worker addresses only the tab it just opened. Never read requests from the page.
async function submitReview(url, text) {
  const wait = () => new Promise(resolve => setTimeout(resolve, 200))
  const sameChat = () => location.origin + location.pathname.replace(/\/$/, '') === url
  const messages = () => document.querySelectorAll('[data-message-author-role="user"], [data-turn="user"]')
  const normalize = value => value.replace(/\s+/g, ' ').trim()
  const visible = selector => Array.from(document.querySelectorAll(selector)).find(el => el.getClientRects().length)
  const composer = () => visible('#prompt-textarea[contenteditable="true"], textarea#prompt-textarea:not(:disabled), form [contenteditable="true"].ProseMirror, textarea[name="prompt-textarea"]:not(:disabled)')
  const busy = () => visible('[data-testid="stop-button"], [data-testid="remove-attachment-button"]')
  const read = input => input instanceof HTMLTextAreaElement ? input.value : input.innerText
  for (let i = 0; i < 90; i++) {
    if (!sameChat()) return 'redirect'
    const input = composer()
    if (!input || !messages().length || document.readyState === 'loading') {
      await wait()
      continue
    }
    // Let the app restore saved drafts and finish mounting its editor.
    await wait()
    await wait()
    if (composer() !== input) continue
    if (!sameChat()) return 'redirect'
    if (busy() || normalize(read(input))) return 'draft'
    input.focus()
    if (document.activeElement !== input || composer() !== input || !sameChat() || normalize(read(input))) return 'input'
    if (input instanceof HTMLTextAreaElement) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
      setter.call(input, text)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    } else {
      // ProseMirror processes multiline plain text through its paste handler.
      const data = new DataTransfer()
      data.setData('text/plain', text)
      const unhandled = input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
      if (unhandled && !normalize(read(input)) && sameChat() && document.activeElement === input)
        document.execCommand('insertText', false, text)
    }
    for (let j = 0; j < 25; j++) {
      await wait()
      if (!sameChat()) return 'redirect'
      if (busy() || composer() !== input || normalize(read(input)) !== normalize(text)) return 'input'
      const send = visible('button[data-testid="send-button"], button#composer-submit-button[aria-label*="Send"], button#composer-submit-button[aria-label*="보내기"]')
      if (!send || send.disabled || send.getAttribute('aria-disabled') === 'true') continue
      const previous = new Set(messages())
      send.click()
      for (let k = 0; k < 25; k++) {
        await wait()
        if (!sameChat()) break
        if (Array.from(messages()).some(el => !previous.has(el) && normalize(el.innerText) === normalize(text))) return 'sent'
      }
      return 'unknown'
    }
    return 'button'
  }
  return 'composer'
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return
  if (request.type === 'ready') {
    respond('ready')
    return
  }
  if (request.type !== 'review') return
  submitReview(request.url, request.text).then(respond, () => respond('unknown'))
  return true
})
