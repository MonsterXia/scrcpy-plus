// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

import isArr = require('./isArr');
import isFn = require('./isFn');
import isObj = require('./isObj');
import mapObj = require('./mapObj');

function cloneDeep<T>(val: T): T {
    if (isArr(val)) {
        // Use the receiver's map so sparse slots and array species are preserved.
        return val.map(function (item: unknown) { return cloneDeep(item); }) as T;
    }
    if (!isObj(val) || isFn(val)) return val;

    const record = val as Record<string, unknown>;
    return mapObj(record, function (item) { return cloneDeep(item); }) as T;
}

export = cloneDeep;
