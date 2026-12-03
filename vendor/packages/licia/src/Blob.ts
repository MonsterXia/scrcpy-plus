// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import root = require('./root')
import each = require('./each')

interface LegacyBlobBuilder {
  append(part: BlobPart): void
  getBlob(type?: string): Blob
}

// Keep both halves of the ambient Blob export: the instance type and the
// actual host constructor (not a wrapper or a subclass).
type CompatBlob = Blob
const CompatBlob: typeof Blob = root.Blob || (function Blob(parts: BlobPart[], options?: BlobPropertyBag) {
  options = options || {}
  const builder = new BlobBuilder()
  each(parts, part => { builder.append(part) })
  return options.type ? builder.getBlob(options.type) : builder.getBlob()
})

const BlobBuilder: new () => LegacyBlobBuilder = root.BlobBuilder || root.WebKitBlobBuilder || root.MSBlobBuilder || root.MozBlobBuilder

export = CompatBlob
