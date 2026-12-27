// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.6.0
 */
import parseHtml = require('./parseHtml')
import isArr = require('./isArr')
import each = require('./each')
import isStr = require('./isStr')
import mapObj = require('./mapObj')

interface ElementNode {
  tag: string
  attrs: Record<string, string>
  content?: TreeNode[]
}
type TreeNode = ElementNode | string

function parse(source: string): TreeNode[] {
  const tree: TreeNode[] = []
  const stack: ElementNode[] = []
  const parent = () => stack[stack.length - 1]
  function append(node: TreeNode) {
    const current = parent()
    if (current) {
      if (!current.content) current.content = []
      current.content.push(node)
    } else tree.push(node)
  }
  parseHtml(source, {
    start(tag, attrs) {
      stack.push({ tag, attrs: mapObj(attrs as Record<string, string>, value => value.replace(/&quot;/g, '"')) })
    },
    end() { append(stack.pop()!) },
    comment(text) { append(`<!--${text}-->`) },
    text: append,
  })
  return tree
}

function stringify(tree: TreeNode | TreeNode[]): string {
  let result = ''
  if (isArr(tree)) {
    each(tree, node => { result += stringify(node) })
  } else if (isStr(tree)) {
    result = tree
  } else {
    result += `<${tree.tag}`
    each(tree.attrs, (value, key) => { result += ` ${key}="${value.replace(/"/g, '&quot;')}"` })
    result += '>'
    if (tree.content) result += stringify(tree.content)
    result += `</${tree.tag}>`
  }
  return result
}

const html: { parse(html: string): any[]; stringify(tree: any[]): string } = { parse, stringify }
export = html
