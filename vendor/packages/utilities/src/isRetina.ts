// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import isBrowser = require('./isBrowser')

const mediaQuery = '(-webkit-min-device-pixel-ratio: 1.25), (min--moz-device-pixel-ratio: 1.25), (-o-min-device-pixel-ratio: 5/4), (min-resolution: 1.25dppx)'
// Keep the import-time result, including the missing matchMedia value on older hosts.
const isRetina: boolean = isBrowser && (window.devicePixelRatio > 1.25 ||
  (window.matchMedia && window.matchMedia(mediaQuery).matches))

export = isRetina
