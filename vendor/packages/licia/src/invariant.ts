// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.17.0
 * callMode: legacy
 */

import root = require('./root');

function invariant(
    condition: boolean, format?: string, a?: string, b?: string,
    c?: string, d?: string, e?: string, f?: string
): void {
    const process = root.process || { env: { NODE_ENV: 'development' } };
    if (process.env.NODE_ENV !== 'production' && format === undefined) {
        throw new Error('invariant requires an error message argument');
    }
    if (condition) return;

    let error: Error & { framesToPop?: number };
    if (format !== undefined) {
        const slots = [a, b, c, d, e, f];
        let used = 0;
        // Leave undefined slots to String.replace's own coercion.
        error = new Error(format.replace(/%s/g, () => slots[used++]!));
        error.name = 'Invariant Violation';
    } else {
        error = new Error(
            'Minified exception occurred; use the non-minified dev environment ' +
            'for the full error message and additional helpful warnings.'
        );
    }
    error.framesToPop = 1;
    throw error;
}

export = invariant;
