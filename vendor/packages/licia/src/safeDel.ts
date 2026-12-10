// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

import castPath = require('./castPath');
import has = require('./has');
import isUndef = require('./isUndef');

function safeDel(obj: any, path: string | string[]): any {
    const segments = castPath(path, obj);
    let current = obj;
    let value: any;

    for (let key = segments.shift(); key; key = segments.shift()) {
        if (!has(current, key)) return undefined;
        value = current[key];
        if (segments.length === 0) delete current[key];
        if (isUndef(value)) return undefined;
        current = value;
    }
    return value;
}

export = safeDel;
