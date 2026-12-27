// SPDX-License-Identifier: MIT
import convertBin from '@scrcpy-plus/utilities/convertBin'
import UiNotification, { type INotifyOptions } from '@scrcpy-plus/ui-notification'
import { isObservable, toJS } from 'mobx'
import type { DragEvent } from 'react'

let notifications: UiNotification | undefined

function createNotifications() {
  const host = document.createElement('div')
  const mount = () => {
    const parent = document.fullscreenElement ?? document.body
    if (host.parentElement !== parent) parent.append(host)
  }
  mount()
  document.addEventListener('fullscreenchange', mount)
  return new UiNotification(host, { position: { x: 'center', y: 'top' } })
}

export function notify(content: string, options?: INotifyOptions) {
  notifications ??= createNotifications()
  notifications.notify(content, options)
}

export async function setMemStore(name: string, val: any) {
  try {
    await main.setMemStore(name, isObservable(val) ? toJS(val) : val)
  } catch {
    console.warn('Could not update the in-memory store')
  }
}

export function isFileDrop(event: DragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files')
}

export function copyData(buf: any, mime: string) {
  // A view can share a larger allocation with unrelated data.
  const data = ArrayBuffer.isView(buf)
    ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength).slice()
    : buf instanceof Blob ? buf : convertBin(buf, 'ArrayBuffer')
  if (data === undefined) throw new TypeError('Unsupported clipboard data')
  const file = new Blob([data], { type: mime })
  return navigator.clipboard.write([new ClipboardItem({ [mime]: file })])
}

let customTitlebar: Promise<boolean> | undefined

export async function getWindowHeight() {
  customTitlebar ??= main.isCustomTitlebar().catch(error => {
    customTitlebar = undefined
    throw error
  })
  if (!await customTitlebar) return window.innerHeight
  const bar = document.querySelector<HTMLElement>('.cet-titlebar')
  return window.innerHeight - Math.round(bar?.getBoundingClientRect().height ?? 0)
}
