import { desktopCapturer, screen, systemPreferences } from 'electron'
import type { BrowserWindow } from 'electron'
import { AutomationFault, checkContext } from '../../common/automation/protocol'
import type { AutomationContext } from '../../common/automation/protocol'
import { waitForRead } from './adapters/waitForRead'
import { workspaceArtifact } from './adapters/workspaceArtifacts'

export async function captureMergedWindow(getWindow: () => BrowserWindow | undefined, context: AutomationContext) {
  const window = getWindow()
  const visible = () => window && !window.isDestroyed() && window.isVisible() && !window.isMinimized()
  if (!window || !visible())
    throw new AutomationFault('UNAVAILABLE', 'Open or restore the merged mirror window before capturing it')

  const bounds = window.getBounds()
  const scale = screen.getDisplayMatching(bounds).scaleFactor
  const thumbnailSize = { width: Math.round(bounds.width * scale), height: Math.round(bounds.height * scale) }
  // Electron's trailing process flag can differ between window handles and
  // enumerated sources. The middle component identifies the native window.
  const nativeWindowId = window.getMediaSourceId().split(':')[1]
  // The columns are separate native WebContentsViews. capturePage() on the host
  // only captures its backing page, omitting those views and the system title bar.
  const sources = await waitForRead(context, () => desktopCapturer.getSources({ types: ['window'], thumbnailSize })
    .catch(() => []))
  if (getWindow() !== window || !visible())
    throw new AutomationFault('UNAVAILABLE', 'The merged mirror window changed during capture')
  const image = sources.find(source => source.id === `window:${nativeWindowId}:0` || source.id === `window:${nativeWindowId}:1`)?.thumbnail
  if (!image || image.isEmpty()) {
    if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted')
      throw new AutomationFault('UNAVAILABLE', 'Allow Screen Recording for Scrcpy Plus in macOS Privacy & Security and reopen the app')
    throw new AutomationFault('UNAVAILABLE', 'The system could not capture the merged mirror window')
  }
  const bytes = image.toPNG()
  checkContext(context)
  if (bytes.length < 24) throw new AutomationFault('UNAVAILABLE', 'The window capture returned an empty PNG')
  return workspaceArtifact('image/png', bytes, { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) })
}
