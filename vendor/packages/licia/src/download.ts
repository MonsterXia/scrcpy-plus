// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import createUrl = require('./createUrl')

function download(data: Blob | File | string | any[], name: string, type?: string): void {
  const link = document.createElement('a')
  const url = createUrl(data, { type: type || 'text/plain' })
  try {
    link.setAttribute('href', url)
    link.setAttribute('download', name)
    link.addEventListener('click', event => event.stopImmediatePropagation())
    document.body.appendChild(link)
    link.click()
  } finally {
    link.remove()
    // Keep the URL alive while the browser dispatches the download.
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

export = download
