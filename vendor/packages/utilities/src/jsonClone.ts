// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.12.0
 * callMode: legacy
 */

function jsonClone<T>(val: T): T {
    // Look up parse before stringify invokes any user-defined toJSON hooks.
    return JSON.parse(JSON.stringify(val));
}

export = jsonClone;
