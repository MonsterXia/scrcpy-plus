import type { MirrorWindow } from 'share/main/lib/window'
import type { ITarget, MirrorDisplay } from '../../common/types'
export interface AutomationWindowObserver {
  readonly guiSignal: AbortSignal
  hasGui(): boolean
  presentation?(): symbol | undefined
  inUse(): boolean
  closeBackend(): Promise<void>
  state(state: string): void
  closeRequested(): boolean
  closed(): boolean
  guiOpened(show?: boolean): void
  automaticVideo<T>(operation: () => Promise<T>): Promise<T>
  input<T>(phase: 'down' | 'move' | 'up' | undefined, operation: (checkPresentation: () => void) => Promise<T>): Promise<T>
}
export type AutomationWindowHooks = (attachment: {
  target: ITarget
  mirrorId?: string
  window: MirrorWindow
  contents?: Electron.WebContents
  gui: boolean
  inputRevision?(): symbol | undefined
  hasPaintedDisplay?(display: MirrorDisplay): boolean
  cleanupState?(state: 'stopping' | 'error'): void
  close(): Promise<void>
}) => AutomationWindowObserver
