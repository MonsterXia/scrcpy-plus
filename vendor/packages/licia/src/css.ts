// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.14.0
 */
import trim = require('./trim')
import repeat = require('./repeat')
import defaults = require('./defaults')
import camelCase = require('./camelCase')

// The parser and formatter follow the reworkcss/css grammar and AST.
const comments = /(\/\*[\s\S]*?\*\/)/gi
const whitespace = /^\s*/
const open = /^{\s*/
const close = /^}/
const propertyName = /^(\*?[-#/*\\\w]+(\[[0-9a-z_-]+\])?)\s*/
const propertyValue = /^((?:'(?:\\'|.)*?'|"(?:\\"|.)*?"|\([^)]*?\)|[^};])+)/
const selector = /^([^{]+)/
const semicolon = /^[;\s]*/
const colon = /^:\s*/
const media = /^@media *([^{]+)/
const keyframes = /^@([-\w]+)?keyframes\s*/
const fontFace = /^@font-face\s*/
const supports = /^@supports *([^{]+)/
const identifier = /^([-\w]+)\s*/
const keyframeSelector = /^((\d+\.\d+|\.\d+|\d+)%?|[a-z]+)\s*/
const comma = /^,\s*/

type Declaration = { type: 'declaration'; property: string; value: string }
type StyleRule = { type: 'rule' | 'keyframe'; selector: string; declarations: Declaration[] }
type Media = { type: 'media'; media: string; rules: Rule[] }
type Supports = { type: 'supports'; supports: string; rules: Rule[] }
type FontFace = { type: 'font-face'; declarations: Declaration[] }
type Keyframes = { type: 'keyframes'; name: string; vendor: string; keyframes: StyleRule[] }
type Directive = 'import' | 'charset' | 'namespace'
type Statement<T extends Directive> = { type: T } & Record<T, string>
type Rule = StyleRule | Media | Supports | FontFace | Keyframes | Statement<'import'> | Statement<'charset'> | Statement<'namespace'>
type Stylesheet = { type: 'stylesheet'; rules: Rule[] }
interface FormatOptions { indent?: string }

class Parser {
  private remaining: string
  private readonly importRule = /^@import\s*([^;]+);/
  private readonly charsetRule = /^@charset\s*([^;]+);/
  private readonly namespaceRule = /^@namespace\s*([^;]+);/

  constructor(input: string) { this.remaining = input.replace(comments, '') }

  parse(): Stylesheet { return { type: 'stylesheet', rules: this.rules() } }

  private match(reg: RegExp): RegExpExecArray | undefined {
    const result = reg.exec(this.remaining)
    if (!result) return
    this.remaining = this.remaining.slice(result[0].length)
    return result
  }

  private expect(reg: RegExp, message: string): void {
    if (!this.match(reg)) throw Error(message)
  }

  private rules(): Rule[] {
    const rules: Rule[] = []
    this.match(whitespace)
    while (this.remaining && this.remaining[0] !== '}') {
      const next = this.atRule() || this.rule()
      rules.push(next)
      this.match(whitespace)
    }
    return rules
  }

  private atRule(): Rule | undefined {
    if (this.remaining[0] !== '@') return
    return this.keyframes() || this.media() || this.supports() ||
      this.statement('import', this.importRule) || this.statement('charset', this.charsetRule) ||
      this.statement('namespace', this.namespaceRule) || this.fontFace()
  }

  private statement<T extends Directive>(type: T, reg: RegExp): Statement<T> | undefined {
    const token = this.match(reg)
    if (token) return { type, [type]: trim(token[1]) } as Statement<T>
  }

  private keyframes(): Keyframes | undefined {
    const token = this.match(keyframes)
    if (!token) return
    const vendor = token[1] || ''
    const id = this.match(identifier)
    if (!id) throw Error('@keyframes missing name')
    this.expect(open, "@keyframes missing '{'")
    const frames: StyleRule[] = []
    let frame: StyleRule | undefined
    while ((frame = this.keyframe())) frames.push(frame)
    this.expect(close, "@keyframes missing '}'")
    return { type: 'keyframes', name: id[1], vendor, keyframes: frames }
  }

  private keyframe(): StyleRule | undefined {
    const names: string[] = []
    let token: RegExpExecArray | undefined
    while ((token = this.match(keyframeSelector))) {
      names.push(token[1])
      this.match(comma)
    }
    if (!names.length) return
    this.match(whitespace)
    return { type: 'keyframe', selector: names.join(', '), declarations: this.declarations() }
  }

  private media(): Media | undefined {
    const token = this.match(media)
    if (!token) return
    const query = trim(token[1])
    this.expect(open, "@media missing '{'")
    this.match(whitespace)
    const rules = this.rules()
    this.expect(close, "@media missing '}'")
    return { type: 'media', media: query, rules }
  }

  private supports(): Supports | undefined {
    const token = this.match(supports)
    if (!token) return
    const query = trim(token[1])
    this.expect(open, "@supports missing '{'")
    const rules = this.rules()
    this.expect(close, "@supports missing '}'")
    return { type: 'supports', supports: query, rules }
  }

  private fontFace(): FontFace | undefined {
    if (!this.match(fontFace)) return
    this.expect(open, "@font-face missing '{'")
    const declarations = this.readProperties()
    this.expect(close, "@font-face missing '}'")
    return { type: 'font-face', declarations }
  }

  private rule(): StyleRule {
    const token = this.match(selector)
    const name = token && trim(token[0])
    if (!name) throw Error('missing selector')
    return { type: 'rule', selector: name, declarations: this.declarations() }
  }

  private declarations(): Declaration[] {
    this.expect(open, "missing '{'")
    this.match(whitespace)
    const declarations = this.readProperties()
    this.expect(close, "missing '}'")
    this.match(whitespace)
    return declarations
  }

  private readProperties(): Declaration[] {
    const declarations: Declaration[] = []
    let token: RegExpExecArray | undefined
    while ((token = this.match(propertyName))) {
      const property = trim(token[0])
      this.expect(colon, "property missing ':'")
      const value = this.match(propertyValue)
      this.match(semicolon)
      this.match(whitespace)
      declarations.push({ type: 'declaration', property, value: value ? trim(value[0]) : '' })
    }
    return declarations
  }
}

class Compiler {
  private level = 0
  private readonly indentation: string

  constructor(options: FormatOptions = {}) {
    defaults(options, { indent: '  ' })
    this.indentation = options.indent!
  }

  stylesheet(node: Stylesheet): string { return this.visit(node.rules, '\n\n') }

  private visit(nodes: (Rule | Declaration)[], delimiter: string): string {
    let text = ''
    const serializers = this as unknown as Record<string, (node: Rule | Declaration) => string>
    for (let index = 0, length = nodes.length; index < length; index++) {
      const node = nodes[index]
      text += serializers[camelCase(node.type)](node)
      if (index < length - 1) text += delimiter
    }
    return text
  }

  private contents(nodes: (Rule | Declaration)[], delimiter: string): string {
    this.level++
    const result = this.visit(nodes, delimiter)
    this.level--
    return result
  }

  private prefix(): string { return repeat(this.indentation, this.level) }

  private media(node: Media): string { return `@media ${node.media} {\n${this.contents(node.rules, '\n\n')}\n}` }
  private supports(node: Supports): string { return `@supports ${node.supports} {\n${this.contents(node.rules, '\n\n')}\n}` }
  private keyframes(node: Keyframes): string { return `@${node.vendor}keyframes ${node.name} {\n${this.contents(node.keyframes, '\n')}\n}` }
  private fontFace(node: FontFace): string { return `@font-face {\n${this.contents(node.declarations, '\n')}\n}` }
  private keyframe(node: StyleRule): string { return this.rule(node) }
  private rule(node: StyleRule): string {
    return `${this.prefix()}${node.selector} {\n${this.contents(node.declarations, '\n')}\n${this.prefix()}}`
  }
  private declaration(node: Declaration): string { return `${this.prefix()}${node.property}: ${node.value};` }
  private import(node: Statement<'import'>): string { return `@import ${node.import};` }
  private charset(node: Statement<'charset'>): string { return `@charset ${node.charset};` }
  private namespace(node: Statement<'namespace'>): string { return `@namespace ${node.namespace};` }
}

const css: { parse(css: string): object; stringify(stylesheet: object, options?: FormatOptions): string } = {
  parse(source) { return new Parser(source).parse() },
  stringify(stylesheet, options) { return new Compiler(options).stylesheet(stylesheet as Stylesheet) },
}
export = css
