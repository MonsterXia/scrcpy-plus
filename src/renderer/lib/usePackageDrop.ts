import { useLayoutEffect } from 'react'
import type { AppOperationScope, ITarget } from 'common/types'
import { installDroppedBundles } from './util'

interface DropOptions {
  enabled?: boolean
  blockInstall?: boolean
  // Omit outside Applications. A null scope means the catalog is unavailable.
  catalogScope?: AppOperationScope | null
}

// Swap the window listener at commit, before a drop can reach the previous panel or device.
export default function usePackageDrop(
  target: Pick<ITarget, 'key' | 'platform' | 'connectionGeneration'> | null | undefined,
  { enabled = true, catalogScope, blockInstall = false }: DropOptions = {},
) {
  const key = target?.platform === 'ios' ? undefined : target?.key
  const harmonyGeneration = target?.platform === 'harmony' ? target.connectionGeneration : undefined
  useLayoutEffect(() => {
    if (!enabled) return
    const scope = catalogScope === undefined && harmonyGeneration !== undefined
      ? { platform: 'harmony' as const, connectionGeneration: harmonyGeneration } : catalogScope
    const onDragOver = (event: DragEvent) => {
      if (Array.from(event.dataTransfer?.types || []).includes('Files')) {
        event.preventDefault()
      }
    }
    const onDrop = (event: DragEvent) => {
      if (event.defaultPrevented || !event.dataTransfer?.files.length) return
      event.preventDefault()
      if (blockInstall) return
      void installDroppedBundles(key, Array.from(event.dataTransfer.files), scope)
    }
    document.addEventListener('dragover', onDragOver)
    document.addEventListener('drop', onDrop)
    return () => {
      document.removeEventListener('dragover', onDragOver)
      document.removeEventListener('drop', onDrop)
    }
  }, [key, harmonyGeneration, enabled, catalogScope, blockInstall])
}
