// SPDX-License-Identifier: MIT
// Both module formats use one constructor, locale, custom host and pending-dialog queue.
import { Modal, defaultWidth } from '#modal-runtime'
export { Modal as default, defaultWidth }
export type { IOptions } from './dialog.js'

if (typeof module !== 'undefined' && typeof exports !== 'undefined' && exports.default === Modal) {
  module.exports = Object.assign(Modal, exports)
}
