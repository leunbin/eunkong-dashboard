// Only accept a physical click or keyboard activation in the configured dashboard.
if (location.origin === DASHBOARD_ORIGIN && window.top === window) {
  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-review-send]')
    if (!event.isTrusted || !button || button.disabled || button.dataset.requestId) return
    const id = crypto.randomUUID()
    button.dataset.requestId = id
    chrome.runtime.sendMessage({
      url: button.dataset.reviewSend,
      text: button.dataset.prompt,
    }).catch(() => 'unknown').then(status => {
      delete button.dataset.requestId
      window.postMessage({ type: 'projectdesk-review', id, status }, location.origin)
    })
  }, true)
}
