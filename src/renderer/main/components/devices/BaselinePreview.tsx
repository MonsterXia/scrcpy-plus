// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'

export function BaselinePreview({ png, name, side, failed, loaded }: {
  png: Uint8Array
  name: string
  side: 'saved' | 'current' | 'editor' | 'approval-saved' | 'approval-current'
  failed: () => void
  loaded?: () => void
}) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([new Uint8Array(png)], { type: 'image/png' }))
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [png])
  const approval = side.startsWith('approval-')
  return url ? <img data-baseline={approval ? undefined : side} data-approval={approval ? side.slice(9) : undefined}
    src={url} alt={name} onError={failed} onLoad={loaded} /> : null
}
