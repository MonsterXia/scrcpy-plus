// SPDX-License-Identifier: MIT
/* module
 * env: node browser
 * test: all
 * callMode: legacy
 */

import defaults = require('./defaults')
import escape = require('./escape')
import escapeJsStr = require('./escapeJsStr')
import type types = require('./types')

declare const _: unknown
const tags = /<%-([\s\S]+?)%>|<%=([\s\S]+?)%>|<%([\s\S]+?)%>|$/g

function template(str: string, util?: any): types.AnyFn {
    const helpers = util ? defaults(util, { escape }) : typeof _ === 'object' ? _ : { escape }
    let cursor = 0
    let body = "__p+='"
    str.replace(tags, (tag, escaped, interpolated, code, offset) => {
        body += escapeJsStr(str.slice(cursor, offset))
        cursor = offset + tag.length
        const expression = escaped || interpolated
        if (expression) {
            const value = escaped ? 'util.escape(__t)' : '__t'
            body += `'+\n((__t=(${expression}))==null?'':${value})+\n'`
        } else if (code) {
            body += `';\n${code}\n__p+='`
        }
        return tag
    })
    // Compatibility compiler for trusted templates. Keep the historical
    // non-strict object scope, print(), and .call(null) renderer invocation.
    const prelude = "var __t,__p='',__j=Array.prototype.join,print=function(){__p+=__j.call(arguments,'');};\n"
    const render = new Function('obj', 'util', `${prelude}with(obj||{}){\n${body}';\n}\nreturn __p;\n`)
    return data => render.call(null, data, helpers)
}

export = template
