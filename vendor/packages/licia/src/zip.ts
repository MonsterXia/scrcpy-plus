// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import restArgs = require('./restArgs')
import unzip = require('./unzip')

const zip: (...arr: Array<any[]>) => Array<any[]> = restArgs(unzip)

export = zip
