// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

import has = require('./has');
import isFn = require('./isFn');
import keys = require('./keys');

interface ComparisonPath {
    left: unknown[];
    right: unknown[];
}

function compare(a: any, b: any, path?: ComparisonPath): boolean {
    if (a === b) return a !== 0 || 1 / a === 1 / b;
    if (a == null || b == null) return false;
    if (a !== a) return b !== b;
    if (typeof a !== 'function' && typeof a !== 'object' && typeof b !== 'object') return false;

    // The legacy script resolves the host's toString for each operand.
    const tag = toString.call(a);
    if (tag !== toString.call(b)) return false;
    switch (tag) {
        case '[object RegExp]':
        case '[object String]':
            return '' + a === '' + b;
        case '[object Number]':
            if (+a !== +a) return +b !== +b;
            return +a === 0 ? 1 / +a === 1 / b : +a === +b;
        case '[object Date]':
        case '[object Boolean]':
            return +a === +b;
    }

    const array = tag === '[object Array]';
    if (!array) {
        if (typeof a !== 'object' || typeof b !== 'object') return false;
        const leftCtor = a.constructor;
        const rightCtor = b.constructor;
        if (leftCtor !== rightCtor &&
            !(isFn(leftCtor) && leftCtor instanceof leftCtor && isFn(rightCtor) && rightCtor instanceof rightCtor) &&
            'constructor' in a && 'constructor' in b) return false;
    }

    const active = path || { left: [], right: [] };
    for (let i = active.left.length - 1; i >= 0; i--) {
        if (active.left[i] === a) return active.right[i] === b;
    }
    active.left.push(a);
    active.right.push(b);

    if (array) {
        let remaining = a.length;
        if (remaining !== b.length) return false;
        while (remaining--) {
            if (!compare(a[remaining], b[remaining], active)) return false;
        }
    } else {
        const names = keys(a);
        const count = names.length;
        if (keys(b).length !== count) return false;
        for (let i = count - 1; i >= 0; i--) {
            const key = names[i];
            if (!has(b, key) || !compare(a[key], b[key], active)) return false;
        }
    }

    active.left.pop();
    active.right.pop();
    return true;
}

function isEqual(val: any, other: any): boolean {
    return compare(val, other);
}

export = isEqual;
