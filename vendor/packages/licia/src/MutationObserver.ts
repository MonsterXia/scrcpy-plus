// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import Class = require('./Class')

type ObserverType = typeof MutationObserver
const host = window as Window & {
  MutationObserver?: ObserverType
  WebKitMutationObserver?: ObserverType
  MozMutationObserver?: ObserverType
}

// The old empty declaration refers to the ambient constructor and instance type.
type Observer = MutationObserver
const Observer: ObserverType = host.MutationObserver || host.WebKitMutationObserver || host.MozMutationObserver || Class({
  initialize: function MutationObserver() {},
  observe() {},
  disconnect() {},
  takeRecords() {},
}) as unknown as ObserverType

export = Observer
