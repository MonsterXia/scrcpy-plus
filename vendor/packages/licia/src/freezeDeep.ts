// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

import freeze = require('./freeze');
import isObj = require('./isObj');
import keys = require('./keys');

function freezeDeep<T>(obj: T): T {
    freeze(obj);
    const record = obj as Record<string, unknown>;
    keys(obj).forEach(function (key) {
        const child = record[key];
        // An already frozen child ends the walk, including a back edge.
        if (isObj(child) && !Object.isFrozen(child)) freezeDeep(child);
    });
    return obj;
}

export = freezeDeep;
