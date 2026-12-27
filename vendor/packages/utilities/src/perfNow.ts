// SPDX-License-Identifier: MIT
import now = require('./now')
import root = require('./root')

type Perf = { now(): number }
type ProcessClock = { hrtime(): [number, number]; uptime(): number }
function measureRelative(): () => number {
    const perf: Perf | undefined = root.performance
    const runtime: ProcessClock | undefined = root.process
    if (perf && perf.now) return () => perf.now()
    if (runtime && runtime.hrtime) {
        const nanos = () => {
            const clock = runtime.hrtime()
            return clock[0] * 1e9 + clock[1]
        }
        const epoch = nanos() - runtime.uptime() * 1e9
        return () => (nanos() - epoch) / 1e6
    }
    const epoch = now()
    return () => now() - epoch
}

const perfNow: () => number = measureRelative()
export = perfNow
