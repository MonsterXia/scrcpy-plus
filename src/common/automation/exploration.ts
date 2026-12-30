// SPDX-License-Identifier: MIT
// The same closed navigation graph is used by the built-in preview and
// explicitly opted-in Android test activities. No general input targets.
export const shop = { device: 'demo-1', app: 'sample.shop' } as const
export interface AndroidShop {
  key: string
  androidAttachment: number
  packageName: string
}
export const destinations = ['home', 'catalog', 'detail'] as const
export type Page = (typeof destinations)[number]
export const links: Record<Page, Page[]> = {
  home: ['catalog'],
  catalog: ['detail', 'home'],
  detail: ['catalog', 'home'],
}

export interface ExploreScope {
  device: 'demo-1' | 'android-usb'
  app: 'sample.shop' | 'test-app'
  allow: Page[]
  steps: number
  seconds: number
}

export type StopReason =
  | 'manual'
  | 'client'
  | 'time'
  | 'steps'
  | 'permission'
  | 'foreground'
  | 'target'
  | 'receipt'
  | 'unavailable'
export interface ExploreReport extends ExploreScope {
  page: Page
  path: { from: Page; to: Page }[]
  expiresAt: number
  reason?: StopReason
  pending?: Page
  checking?: boolean
}

export interface ExploreView extends ExploreReport {
  id: string
  proposal?: string
  delivery?: string
  android?: AndroidShop
}

export type ExploreRequest =
  | { command: 'status' | 'leave' }
  | ({ command: 'grant'; code: string; android?: AndroidShop } & ExploreScope)
  | { command: 'approve'; id: string; proposal: string; from: Page; to: Page }
  | { command: 'receipt'; id: string; delivery: string; page: Page }
  | { command: 'takeover'; id: string }
export type IpcExplore = (
  request: ExploreRequest
) => Promise<ExploreView | undefined>
