// SPDX-License-Identifier: MIT
/* Theme helper.
 *
 * ### on
 *
 * Bind change event.
 *
 * ### off
 *
 * Unbind change event.
 *
 * ### get
 *
 * Get current theme(light or dark).
 */

/* example
 * theme.on('change', function(theme) {
 *     console.log(theme); // -> 'dark'
 * });
 * theme.get(); // -> 'light'
 */

/* module
 * env: browser
 * since: 1.44.0
 */

import Emitter = require('./Emitter')
import MediaQuery = require('./MediaQuery')

declare namespace theme {
    interface ITheme extends Emitter {
        get(): string
    }
}

const media = new MediaQuery('(prefers-color-scheme: dark)')
const theme = {
    get(): string {
        return media.isMatch() ? 'dark' : 'light'
    },
} as theme.ITheme

Emitter.mixin(theme)
media.on('match', () => theme.emit('change', 'dark'))
media.on('unmatch', () => theme.emit('change', 'light'))

export = theme
