// SPDX-License-Identifier: MIT
import allKeys = require('./allKeys')
import createAssigner = require('./createAssigner')

const defaults: {
    <T, T1>(obj: T, source1: T1): T & T1
    <T, T1, T2>(obj: T, source1: T1, source2: T2): T & T1 & T2
    <T, T1, T2, T3>(obj: T, source1: T1, source2: T2, source3: T3): T & T1 & T2 & T3
    (obj: any, ...src: any[]): any
} = createAssigner(allKeys, true)

export = defaults
