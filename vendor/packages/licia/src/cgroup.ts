// SPDX-License-Identifier: MIT
/* module
 * env: node
 * test: manual
 * since: 1.35.0
 */
import memoize = require('./memoize')
import toNum = require('./toNum')
import trim = require('./trim')
import range = require('./range')
import startWith = require('./startWith')

declare function require(id: 'fs'): {
    existsSync(path: string): boolean
    readFileSync(path: string, encoding: 'utf8'): string
}

const nativeFs = require('fs')
const mount = '/sys/fs/cgroup/'
const isV2 = memoize(() => nativeFs.existsSync(mount + 'cgroup.controllers'))

function read(name: string): string {
    return nativeFs.readFileSync(mount + name, 'utf8')
}

function readCpuStat(): Record<string, string> {
    const fields: Record<string, string> = {}
    for (const line of read('cpu.stat').split('\n')) {
        const field = trim(line)
        if (!field) continue
        const [name, value] = field.split(' ')
        fields[name] = value
    }
    return fields
}

function parseCpuList(list: string): number[] {
    let cpus: number[] = []
    for (const part of list.split(',')) {
        const [first, last] = part.split('-')
        if (last === undefined) cpus.push(toNum(first))
        else cpus = cpus.concat(range(toNum(first), toNum(last) + 1))
    }
    return cpus
}

const cgroup = {
    cpu: {
        stat() {
            return { usage: isV2()
                ? toNum(readCpuStat().usage_usec)
                : Math.round(toNum(read('cpuacct/cpuacct.usage')) / 1000) }
        },
        max() {
            if (isV2()) {
                const quota = read('cpu.max')
                if (startWith(quota, 'max')) return Infinity
                const [limit, period] = quota.split(' ')
                return toNum(limit) / toNum(period)
            }
            const limit = toNum(read('cpu/cpu.cfs_quota_us'))
            return limit === -1 ? Infinity : limit / toNum(read('cpu/cpu.cfs_period_us'))
        },
    },
    cpuset: {
        cpus() {
            const file = isV2() ? 'cpuset.cpus.effective' : 'cpuset/cpuset.effective_cpus'
            return { effective: parseCpuList(read(file)) }
        },
    },
    memory: {
        max() {
            if (!isV2()) return toNum(read('memory/memory.limit_in_bytes'))
            const limit = read('memory.max')
            // The old reader does not trim the unlimited marker.
            return limit === 'max' ? Infinity : toNum(limit)
        },
        current() {
            return toNum(read(isV2() ? 'memory.current' : 'memory/memory.usage_in_bytes'))
        },
    },
    version(): number {
        return isV2() ? 2 : 1
    },
}

export = cgroup
