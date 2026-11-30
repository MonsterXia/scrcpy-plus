// SPDX-License-Identifier: MIT
const observers = new Set<() => void>()
let source = ''

function update(next: string) {
  if (typeof next !== 'string' || next === source) return
  source = next
  for (const notify of observers) notify()
}

// Called by the video route before async language setup and the lazy React import.
export function startVideoSession() {
  update(new URLSearchParams(window.location.search).get('videoUrl') ?? '')
  const unsubscribe = main.on('setVideoUrl', update)
  window.addEventListener('pagehide', unsubscribe, { once: true })
}

export function subscribeVideo(notify: () => void) {
  observers.add(notify)
  return () => { observers.delete(notify) }
}

export function getVideoUrl() {
  return source
}

export function videoTitle(url: string) {
  if (!url) return PRODUCT_NAME
  try {
    const media = new URL(url, window.location.href)
    if (media.protocol === 'data:') return PRODUCT_NAME
    const name = media.pathname.split('/').pop()
    // Decode well-formed escapes even if another part contains a literal percent.
    return name?.replace(/(?:%[\da-f]{2})+/gi, part => {
      try { return decodeURIComponent(part) } catch { return part }
    }) || PRODUCT_NAME
  } catch {
    return PRODUCT_NAME
  }
}
