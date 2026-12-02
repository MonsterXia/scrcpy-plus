// SPDX-License-Identifier: MIT
import createAssigner = require('./createAssigner')
import keys = require('./keys')

const extendOwn: (destination: any, ...sources: any[]) => any = createAssigner(keys, false)

export = extendOwn
