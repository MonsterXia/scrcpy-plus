// SPDX-License-Identifier: MIT
import isBrowser = require('./isBrowser')
import isNode = require('./isNode')
import random = require('./random')

type NodeCrypto = { randomBytes(size: number): Uint8Array }
type CommonJsOwner = { require(id: 'crypto'): NodeCrypto }
declare const module: CommonJsOwner
declare const process: {
    getBuiltinModule?(id: 'crypto'): NodeCrypto
    mainModule?: CommonJsOwner
}

function nodeProvider(): NodeCrypto {
    // The current Node built-in loader works even when Rollup supplies a
    // synthetic module wrapper. Keep older direct CommonJS working, too.
    if (process.getBuiltinModule) return process.getBuiltinModule('crypto')
    const local = module
    if (typeof local.require === 'function') return local.require('crypto')
    const main = process.mainModule
    if (main && typeof main.require === 'function') return main.require('crypto')
    // In older Node hosts without an entry module, a bundle can only reach
    // the enclosing CommonJS require through the original late lookup.
    // This compatibility path is never entered by the browser branch.
    return eval('require')('crypto')
}

function selectGenerator(): (size: number) => Uint8Array {
    if (isBrowser) {
        const browser = window as Window & { msCrypto?: Crypto }
        const provider = browser.crypto || browser.msCrypto
        if (provider) return size => {
            const bytes = new Uint8Array(size)
            provider.getRandomValues(bytes)
            return bytes
        }
    } else if (isNode) {
        const provider = nodeProvider()
        return size => provider.randomBytes(size)
    }
    return size => {
        const bytes = new Uint8Array(size)
        for (let index = 0; index < size; index++) bytes[index] = random(0, 255)
        return bytes
    }
}

const randomBytes = selectGenerator()
export = randomBytes
