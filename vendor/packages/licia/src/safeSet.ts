// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

import castPath = require('./castPath');
import isStr = require('./isStr');
import isSymbol = require('./isSymbol');
import isUndef = require('./isUndef');
import toStr = require('./toStr');

function safeSet(obj: any, path: string | string[], val: any): void {
    const segments = castPath(path, obj);
    const leaf = segments.pop();
    let current = obj;

    // The supplied array is consumed in place. Only intermediate segments
    // use the legacy coercion and filtering rules.
    for (let segment: unknown = segments.shift(); !isUndef(segment); segment = segments.shift()) {
        const key = isStr(segment) || isSymbol(segment) ? segment : toStr(segment);
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') return;
        if (!current[key]) current[key] = {};
        current = current[key];
    }
    current[leaf!] = val;
}

export = safeSet;
