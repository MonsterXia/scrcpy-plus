// SPDX-License-Identifier: MIT
/// <reference lib="es2015.promise" />
/* module
 * env: browser
 * callMode: legacy
 * since: 1.4.0
 */
function prefetchByLink(url: string): Promise<Event> {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link')
    link.rel = 'prefetch'
    link.href = url
    link.onload = resolve
    link.onerror = reject
    document.head.appendChild(link)
  })
}

function prefetchByXhr(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('GET', url, (request.withCredentials = true))
    request.onload = () => {
      if (request.status === 200) resolve()
      else reject()
    }
    request.onerror = reject
    request.onabort = reject
    request.ontimeout = reject
    request.send()
  })
}

const probe = document.createElement('link')
const supportsLink = probe.relList?.supports && probe.relList.supports('prefetch')
// The old declaration is void, although the link path resolves with its load event.
const prefetch = (supportsLink ? prefetchByLink : prefetchByXhr) as (url: string) => Promise<void>

export = prefetch
