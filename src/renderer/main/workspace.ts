import type { ITarget } from 'common/types'

// Keep the saved panel key and existing desktop automation selectors stable.
export const deviceLogsPage = 'hilog'

export const navigationGroups = [
  { id: 'devices', pages: ['overview', 'application', 'files', 'screenshot'] },
  { id: 'debugging', pages: ['shell', deviceLogsPage, 'process', 'layout', 'webview'] },
] as const

type SidebarPage = (typeof navigationGroups)[number]['pages'][number]
const mainPages = ['devices', 'settings', 'overview', 'home', 'tools', 'projects', 'quality', 'assistant'] as const
type MainPage = (typeof mainPages)[number]
export type ToolPage = Exclude<SidebarPage, MainPage>
export type WorkspacePage = MainPage | ToolPage

export const toolIcons = {
  overview: 'phone', application: 'grid', files: 'file', screenshot: 'camera',
  [deviceLogsPage]: 'list', shell: 'terminal', process: 'processor', layout: 'debug', webview: 'browser',
} as const satisfies Record<SidebarPage, string>

export interface HomeShortcut { destination: 'mirror' | 'workflow' }
export interface HomePreferences {
  layout: 'daily' | 'testing'
  start: 'last' | 'home' | 'devices'
}

export function homePreferences(saved?: unknown): HomePreferences {
  const prefs = saved && typeof saved === 'object' ? saved as Partial<HomePreferences> : {}
  return {
    layout: prefs.layout === 'testing' ? 'testing' : 'daily',
    start: prefs.start === 'home' || prefs.start === 'devices' ? prefs.start : 'last',
  }
}

const workspacePages = new Set<string>([
  ...mainPages,
  ...navigationGroups.flatMap(({ pages }) => [...pages]),
])

export function restorePage(page: string): WorkspacePage {
  return workspacePages.has(page) ? (page as WorkspacePage) : 'devices'
}

export function isToolPage(page: string): page is ToolPage {
  return workspacePages.has(page) && !mainPages.some((entry) => entry === page)
}

export function isOverviewDevice(target: ITarget) {
  return target.platform !== 'ios' || target.transport === 'usb'
}

export function hasIosTools(target: ITarget) {
  return target.state === 'ready' && target.transport === 'usb'
}
