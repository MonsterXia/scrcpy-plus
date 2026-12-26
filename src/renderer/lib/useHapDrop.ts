import { useLayoutEffect } from 'react'
import { installDroppedBundles } from './util'

interface DropOptions {
  enabled?: boolean
  blockInstall?: boolean
  // Omit outside Applications. A null user means the catalog is unavailable.
  catalogUserId?: string | null
}

// Swap the window listener at commit, before a drop can reach the previous panel or device.
export default function useHapDrop(
  connectKey?: string,
  connectionGeneration?: number,
  { enabled = true, catalogUserId, blockInstall = false }: DropOptions = {},
) {
  useLayoutEffect(() => {
    if (!enabled) return
    const device = connectionGeneration === undefined ? undefined : { connectionGeneration }
    const scope = catalogUserId === undefined ? device
      : catalogUserId ? { ...device, androidUserId: catalogUserId } : null
    const onDragOver = (event: DragEvent) => {
      if (Array.from(event.dataTransfer?.types || []).includes('Files')) {
        event.preventDefault()
      }
    }
    const onDrop = (event: DragEvent) => {
      if (event.defaultPrevented || !event.dataTransfer?.files.length) return
      event.preventDefault()
      if (blockInstall) return
      void installDroppedBundles(connectKey, Array.from(event.dataTransfer.files), scope)
    }
    document.addEventListener('dragover', onDragOver)
    document.addEventListener('drop', onDrop)
    return () => {
      document.removeEventListener('dragover', onDragOver)
      document.removeEventListener('drop', onDrop)
    }
  }, [connectKey, connectionGeneration, enabled, catalogUserId, blockInstall])
}
