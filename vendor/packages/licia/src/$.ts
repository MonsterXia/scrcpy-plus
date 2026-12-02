// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import Select = require('./Select')
import $attr = require('./$attr')
import $class = require('./$class')
import $css = require('./$css')
import $data = require('./$data')
import $event = require('./$event')
import $insert = require('./$insert')
import $offset = require('./$offset')
import $property = require('./$property')
import $remove = require('./$remove')
import $safeEls = require('./$safeEls')
import $show = require('./$show')
import extendOwn = require('./extendOwn')
import isStr = require('./isStr')
import types = require('./types')

declare namespace $ {
    class $ extends Select {
        find(selector: string): $;
        each(fn: types.AnyFn): $;
        offset(): $offset.IOffset;
        hide(): $;
        show(): $;
        first(): $;
        last(): $;
        get(index: number): Element;
        eq(index: number): $;
        on(event: string, selector: string, handler: types.AnyFn): $;
        on(event: string, handler: types.AnyFn): $;
        off(event: string, selector: string, handler: types.AnyFn): $;
        off(event: string, handler: types.AnyFn): $;
        html(): string;
        html(value: string): $;
        text(): string;
        text(value: string): $;
        val(): string;
        val(value: string): $;
        css(name: string): string;
        css(name: string, value: string): $;
        css(properties: types.PlainObj<string | number>): $;
        attr(name: string): string;
        attr(name: string, value: string): $;
        attr(attributes: types.PlainObj<string>): $;
        data(name: string): string;
        data(name: string, value: string): $;
        data(attributes: types.PlainObj<string>): $;
        rmAttr(name: string): $;
        remove(): $;
        addClass(name: string | string[]): $;
        rmClass(name: string): $;
        toggleClass(name: string): $;
        hasClass(name: string): boolean;
        parent(): $;
        append(content: string | Element): $;
        prepend(content: string | Element): $;
        before(content: string | Element): $;
        after(content: string | Element): $;
    }
}

function $(selector: string | Element | Document): $.$ {
  return new Select(selector) as $.$
}

// Select provides numbered elements and length at runtime. The deep paths
// consume those same two parts of their public NodeList input.
type Receiver = $.$ & NodeListOf<Element>

function field(key: keyof typeof $property) {
  return function (this: Receiver, value?: string) {
    if (value === undefined) return $property[key](this)
    $property[key](this, value)
    return this
  }
}

interface NamedAccessor<T> {
  (nodes: $safeEls.El, name: string): string
  (nodes: $safeEls.El, name: string, value: string): void
  (nodes: $safeEls.El, values: types.PlainObj<T>): void
}

function named<T>(access: NamedAccessor<T>) {
  return function (this: Receiver, name: string | types.PlainObj<T>, value?: string) {
    if (isStr(name)) {
      if (value === undefined) return access(this, name)
      access(this, name, value)
    } else {
      access(this, name)
    }
    return this
  }
}

function edit<T>(apply: (elements: $safeEls.El, argument: T) => void) {
  return function (this: Receiver, argument: T) {
    apply(this, argument)
    return this
  }
}

function listen(action: 'on' | 'off') {
  return function (this: Receiver, event: string, selector: string | types.AnyFn, handler?: types.AnyFn) {
    if (handler === undefined) $event[action](this, event, selector as types.AnyFn)
    else $event[action](this, event, selector as string, handler)
    return this
  }
}

// Both direct Select consumers and $ selections share these methods.
extendOwn(Select.prototype, {
  offset(this: Receiver) { return $offset(this) },
  hide(this: Receiver) { return this.css('display', 'none') },
  show(this: Receiver) { $show(this); return this },
  first(this: Receiver) { return $(this[0]) },
  last(this: Receiver) { return $(this[this.length - 1]) },
  get(this: Receiver, index: number) { return this[index] },
  eq(this: Receiver, index: number) { return $(this[index]) },
  on: listen('on'),
  off: listen('off'),
  html: field('html'),
  text: field('text'),
  val: field('val'),
  css: named<string | number>($css),
  attr: named<string>($attr),
  data: named<string>($data),
  rmAttr: edit((nodes, name: string) => $attr.remove(nodes, name)),
  remove(this: Receiver) { $remove(this); return this },
  addClass: edit((nodes, name: string | string[]) => $class.add(nodes, name)),
  rmClass: edit((nodes, name: string) => $class.remove(nodes, name)),
  toggleClass: edit((nodes, name: string) => $class.toggle(nodes, name)),
  hasClass(this: Receiver, name: string) { return $class.has(this, name) },
  parent(this: Receiver) { return $(this[0].parentNode as Element) },
  append: edit((nodes, content: string | Element) => $insert.append(nodes, content)),
  prepend: edit((nodes, content: string | Element) => $insert.prepend(nodes, content)),
  before: edit((nodes, content: string | Element) => $insert.before(nodes, content)),
  after: edit((nodes, content: string | Element) => $insert.after(nodes, content)),
})

export = $
