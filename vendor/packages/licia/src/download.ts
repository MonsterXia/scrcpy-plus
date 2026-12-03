// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import createUrl = require('./createUrl')

function download(data: Blob | File | string | any[], name: string, type?: string): void {
  const link = document.createElement('a')
  link.setAttribute('href', createUrl(data, { type: type || 'text/plain' }))
  link.setAttribute('download', name)
  link.addEventListener('click', event => event.stopImmediatePropagation())
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

export = download
