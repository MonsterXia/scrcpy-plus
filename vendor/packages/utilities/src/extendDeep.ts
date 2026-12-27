// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

import cloneDeep = require('./cloneDeep');
import each = require('./each');
import isPlainObj = require('./isPlainObj');

function extendDeep(destination: any, ...sources: any[]): any;
function extendDeep(destination: any): any {
    let result = destination;
    for (let index = 1, count = arguments.length; index < count; index++) {
        const source = arguments[index];
        if (!isPlainObj(result) || !isPlainObj(source)) {
            result = cloneDeep(source);
            continue;
        }

        each(source, function (_value: unknown, key: string) {
            if (key === '__proto__' || key === 'constructor' || key === 'prototype') return;
            // each reads the value before this callback. The merge reads it again,
            // after the destination read, as in the original accessor ordering.
            const previous = result[key];
            result[key] = extendDeep(previous, source[key]);
        });
    }
    return result;
}

export = extendDeep;
