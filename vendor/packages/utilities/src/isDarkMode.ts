// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * since: 1.19.0
 */
import MediaQuery = require('./MediaQuery')

const query = new MediaQuery('(prefers-color-scheme: dark)')
function isDarkMode(): boolean {
  return query.isMatch()
}

export = isDarkMode
