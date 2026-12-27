// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import types = require('./types')

function loadImg(src: string, cb?: types.AnyFn): void {
  const image = new Image()
  image.onload = () => { if (cb) cb(null, image) }
  image.onerror = error => { if (cb) cb(error) }
  image.src = src
}

export = loadImg
