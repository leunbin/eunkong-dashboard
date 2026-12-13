// The worker addresses only the tab it just opened. Never read requests from the page.
async function submitReview(url, text) {
  const wait = () => new Promise(resolve => setTimeout(resolve, 200))
  const sameChat = () => {
    if (location.origin + location.pathname.replace(/\/$/, '') !== url) return false
    // The sidebar may be collapsed. If it identifies a selected conversation, it must agree.
    const selected = document.querySelector('nav a[aria-current="page"][href*="/c/"]')
    return !selected || new URL(selected.href).pathname.replace(/\/$/, '') === location.pathname.replace(/\/$/, '')
  }
  const normalize = value => value.replace(/\s+/g, ' ').trim()
  const isVisible = el =>
    el.getClientRects().length && getComputedStyle(el).visibility === 'visible' && !el.closest('[inert], [aria-hidden="true"]')
  const visible = selector => Array.from(document.querySelectorAll(selector)).find(isVisible)
  const composer = () => visible([
    '#prompt-textarea:is([contenteditable="true"], [contenteditable="plaintext-only"])',
    ':is(form, #thread-bottom, [data-testid="composer"]) .ProseMirror[contenteditable="true"]',
    'main .ProseMirror[contenteditable="true"][role="textbox"]:not(article *)',
  ].join(',')) ?? visible('textarea:is(#prompt-textarea, [name="prompt-textarea"]):not(:disabled, :read-only)')
  const unavailable = () => visible('[aria-modal="true"], main[aria-busy="true"]') ||
    visible('main [role="alert"]')?.innerText.trim()
  const busy = () => visible('[data-testid="stop-button"], [data-testid="remove-attachment-button"]')
  const read = input => input instanceof HTMLTextAreaElement ? input.value : input.innerText
  function sendControl(input) {
    const root = input.closest('form, [data-testid="composer"], #thread-bottom') ?? input.parentElement
    const candidates = new Set([
      ...root.querySelectorAll('button, [role="button"]'),
      ...document.querySelectorAll('[data-testid="send-button"], #composer-submit-button'),
    ])
    for (const button of candidates) {
      if (!isVisible(button) || button.closest('article, [role="menu"]')) continue
      const label = [button.getAttribute('aria-label'), button.title, button.innerText, button.dataset.testid].join(' ')
      if (/voice|dictat|record|stop|cancel|microphone|음성|녹음|중지|취소|마이크|받아쓰기/i.test(label)) continue
      if (button.dataset.testid === 'send-button' || button.id === 'composer-submit-button' ||
          /^(?:(?:메시지|프롬프트|질문|요청|채팅)\s*)?(?:전송(?:하기)?|보내기)|^send\b/i.test(label.trim()) ||
          (button.matches('button[type="submit"]') && button.form?.contains(input) && !label.trim())) return button
    }
  }
  // Verify a newly rendered copy of the request without relying on ChatGPT's turn attributes.
  async function sendOnce(send, input) {
    const added = new Set()
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          const element = node instanceof HTMLElement ? node : node.parentElement
          if (element && !element.closest('form, [contenteditable], textarea, script, style')) added.add(element)
        }
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    try {
      if (send) {
        send.click()
      } else {
        // One keyboard attempt only when no send control was identified.
        input.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true,
        }))
      }
      for (let k = 0; k < 25; k++) {
        await wait()
        if (!sameChat()) break
        for (const el of added) {
          if (!el.isConnected || !el.getClientRects().length || el.contains(input) || el.querySelector('[contenteditable], textarea')) continue
          if (normalize(el.innerText).includes(normalize(text))) return 'sent'
        }
      }
      return 'unknown'
    } finally {
      observer.disconnect()
    }
  }

  let stableInput
  let stableSince = 0
  for (let i = 0; i < 90; i++) {
    if (!sameChat()) return 'redirect'
    const input = composer()
    // The exact conversation route and a stable editor are sufficient even when
    // ChatGPT virtualizes all previous turns. Wait for drafts and redirects.
    if (!input || document.readyState === 'loading' || unavailable()) {
      stableInput = undefined
      await wait()
      continue
    }
    if (stableInput !== input) {
      stableInput = input
      stableSince = performance.now()
    }
    if (performance.now() - stableSince < 1200) {
      await wait()
      continue
    }
    if (busy() || normalize(read(input))) return 'draft'
    input.focus()
    if (document.activeElement !== input || composer() !== input) continue
    if (!sameChat()) return 'redirect'
    if (normalize(read(input)) || busy()) return 'draft'
    if (input instanceof HTMLTextAreaElement) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
      setter.call(input, text)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    } else {
      // ProseMirror processes multiline plain text through its paste handler.
      const data = new DataTransfer()
      data.setData('text/plain', text)
      const unhandled = input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
      if (!unhandled) await wait()
      if (!normalize(read(input)) && sameChat() && composer() === input && document.activeElement === input && !busy())
        document.execCommand('insertText', false, text)
    }
    for (let j = 0; j < 25; j++) {
      await wait()
      if (!sameChat()) return 'redirect'
      if (unavailable() || busy() || composer() !== input || normalize(read(input)) !== normalize(text)) return 'input'
      const send = sendControl(input)
      if (send) {
        if (send.matches(':disabled, [aria-disabled="true"]')) {
          if (j === 24) return 'button'
          continue
        }
        return sendOnce(send, input)
      }
    }
    if (document.activeElement !== input) return 'missingButton'
    return sendOnce(null, input)
  }
  return !composer() ? 'composer' : 'focus'
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return
  if (request.type === 'ready') {
    respond('ready')
    return
  }
  if (request.type !== 'review') return
  // Never log the destination or review text.
  console.info('[ProjectDesk] 리뷰 요청 수신', chrome.runtime.getManifest().version)
  submitReview(request.url, request.text).catch(() => 'unknown').then(status => {
    console.info('[ProjectDesk] 리뷰 전송 결과', status)
    respond(status)
  })
  return true
})
