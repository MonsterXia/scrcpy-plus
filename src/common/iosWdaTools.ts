export type IosWdaPanel = 'layout' | 'screenshot'

export interface IosElementRect {
  x: number
  y: number
  width: number
  height: number
}

export interface IosLayoutElement {
  type: string
  name?: string
  label?: string
  rect?: IosElementRect
  enabled?: boolean
  visible?: boolean
  availabilityUnknown?: true
  incomplete?: true
  focused?: boolean
  depth: number
}

export interface IosWdaSnapshot {
  png: string
  rotation: number
  width: number
  height: number
  screenWidth: number
  screenHeight: number
  elements?: IosLayoutElement[]
}

export type IpcIosWdaSnapshot = (deviceKey: string, panel: IosWdaPanel, requestId: string, generation?: number) => Promise<IosWdaSnapshot>
export type IpcCancelIosWdaSnapshot = (requestId: string) => Promise<void>
export type IpcSaveIosWdaScreenshot = (png: string, requestId: string, variant?: 'annotated' | 'scroll') => Promise<boolean>
