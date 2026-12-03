// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import Tween = require('./Tween')
import defaults = require('./defaults')
import noop = require('./noop')
import isNum = require('./isNum')
import $offset = require('./$offset')
import type types = require('./types')

interface Options {
  tolerance?: number
  duration?: number
  easing?: string | Function
  callback?: types.AnyFn
}
const defaultsForScroll = { tolerance: 0, duration: 800, easing: 'outQuart', callback: noop }

function scrollTo(target: Element | string | number, options: Options): any
function scrollTo(target: Element | string | number, options?: Options): void {
  const settings = defaults(options || {}, defaultsForScroll)
  const top = isNum(target) ? target : $offset(target).top
  const tween = new Tween({ y: window.pageYOffset })
    .on('update', (position: { y: number }) => { window.scroll(0, position.y) })
    .on('end', () => { settings.callback() }) as Tween
  tween.to({ y: top - settings.tolerance }, settings.duration, settings.easing).play()
}

export = scrollTo
