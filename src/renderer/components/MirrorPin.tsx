// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useEffect, useState } from 'react'
import type { MirrorPinState } from 'common/types'
import { t } from 'common/util'
import ToolbarIcon from 'share/renderer/components/ToolbarIcon'

export default observer(function MirrorPin() {
  const [state, setState] = useState<MirrorPinState>()
  useEffect(() => {
    // Snapshots and changes share one ordered event stream, even on reparenting.
    const unsubscribe = main.on('mirrorPinChanged', setState)
    void main.mirrorPin().catch(console.error)
    return unsubscribe
  }, [])
  return <ToolbarIcon icon="pin" title={t('alwaysOnTop')} disabled={!state}
    pressed={state?.pinned ?? false} state={state?.pinned ? 'hover' : ''}
    onClick={() => {
      if (state) void main.mirrorPin(state.windowId).catch(console.error)
    }} />
})
