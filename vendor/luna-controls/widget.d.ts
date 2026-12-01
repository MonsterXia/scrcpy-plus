// SPDX-License-Identifier: MIT
import Emitter from 'licia/Emitter'
import $ from 'licia/$'

export function publishConstructor(target: NodeModule | undefined, ctor: Function): void
export function platform(): string
export class Widget extends Emitter {
  constructor(container: HTMLElement, name: string, options: object, defaults?: object)
  container: HTMLElement
  $container: ReturnType<typeof $>
  protected life: AbortController
  c(value: string): string
  element<K extends keyof HTMLElementTagNameMap>(tag: K, part?: string, parent?: Element): HTMLElementTagNameMap[K]
  getOption(key: string): any
  setOption(key: string | object, value?: any): void
  addSubComponent(widget: Widget): void
  removeSubComponent(widget: Widget): void
  destroySubComponents(): void
  destroy(): void
}
