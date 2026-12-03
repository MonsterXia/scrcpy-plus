// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import memoize = require('./memoize')
import camelCase = require('./camelCase')
import upperFirst = require('./upperFirst')
import has = require('./has')
import kebabCase = require('./kebabCase')

const vendors = ['Webkit', 'Moz', 'ms', 'O']
// The same global expression serves both operations, including its lastIndex
// when dash() operates on a memoized property name.
const vendorPattern = /^(O)|(ms)|(Moz)|(Webkit)|(-o-)|(-ms-)|(-moz-)|(-webkit-)/g
const style = document.createElement('p').style

namespace propertyName {
  export function prefix(name: string): string {
    const property = camelCase(name.replace(vendorPattern, ''))
    if (has(style, property)) return property
    for (const vendor of vendors) {
      const candidate = vendor + upperFirst(property)
      if (has(style, candidate)) return candidate
    }
    return property
  }

  export namespace prefix {
    export function dash(name: string): string {
      const property = propertyName.prefix(name)
      return (vendorPattern.test(property) ? '-' : '') + kebabCase(property)
    }
  }
}

// Publish the actual memoized functions, but retain the declaration's
// callable namespace (including `import dash = prefix.dash`).
const cached = memoize(propertyName.prefix) as typeof propertyName.prefix
cached.dash = memoize(propertyName.prefix.dash)
propertyName.prefix = cached
import prefix = propertyName.prefix
export = prefix
