// SPDX-License-Identifier: MIT
import perfNow = require('./perfNow')
import type types = require('./types')

function timeTaken(fn: types.AnyFn): number {
    const before = perfNow()
    fn()
    const after = perfNow()
    return after - before
}

export = timeTaken
