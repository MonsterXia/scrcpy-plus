// SPDX-License-Identifier: MIT
/* Get CallSite objects in v8.
 *
 * [Stack trace API](https://v8.dev/docs/stack-trace-api)
 */

/* example
 * stackTrace(); // -> List of CallSite objects
 */

/* module
 * env: node browser
 * since: 1.5.3
 * callMode: legacy
 */

type StackFormatter = (error: Error, frames: any[]) => any
const stackHost = Error as ErrorConstructor & { prepareStackTrace?: StackFormatter }

function stackTrace(): any[] {
    const previous = stackHost.prepareStackTrace
    stackHost.prepareStackTrace = (_error, frames) => frames
    try {
        const stack = new Error().stack as unknown as any[]
        return stack.slice(1)
    } finally {
        stackHost.prepareStackTrace = previous
    }
}

export = stackTrace
