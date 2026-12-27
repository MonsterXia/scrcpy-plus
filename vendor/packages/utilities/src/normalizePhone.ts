// SPDX-License-Identifier: MIT
/* module
 * since: 1.13.0
 */
import trim = require('./trim')

function normalizePhone(phone: string, options: { countryCode: number; trunkPrefix?: boolean }): string {
    const text = trim(phone)
    const { countryCode, trunkPrefix = false } = options
    const plus = /^\+/.test(text)
    let digits = text.replace(/\D/g, '')
    if (plus) digits = digits.replace(new RegExp(`^${countryCode}`), '')
    // This option removes one leading digit, not just a zero.
    const local = trunkPrefix ? digits.replace(/^\d/, '') : digits
    return '+' + (countryCode + local)
}

export = normalizePhone
