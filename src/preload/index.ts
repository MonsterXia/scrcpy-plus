// SPDX-License-Identifier: MIT
import { contextBridge } from 'electron'
import files from 'share/preload/node'
import documentTools from 'share/preload/preload'
import desktop from './main'

const publicApi = { preload: documentTools, main: desktop, node: files }

for (const [name, api] of Object.entries(publicApi)) {
  contextBridge.exposeInMainWorld(name, api)
}

declare global {
  const preload: typeof publicApi.preload
  const main: typeof publicApi.main
  const node: typeof publicApi.node
}
