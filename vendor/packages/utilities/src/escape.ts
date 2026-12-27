// SPDX-License-Identifier: MIT
const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#x27;',
    '`': '&#x60;',
}
const special = /[&<>"'`]/
const specials = /[&<>"'`]/g

function escape(text: string): string {
    // Avoid calling replace on values with no special characters, as before.
    if (!special.test(text)) return text
    return text.replace(specials, character => entities[character])
}

// Legacy JS (including unescape) reads this table. The declaration has
// always exposed only the callable signature.
const legacyEscape: typeof escape & { map?: typeof entities } = escape
legacyEscape.map = entities

export = escape
