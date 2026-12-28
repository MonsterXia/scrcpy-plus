// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { observer } from 'mobx-react-lite'
import type { MirrorFrameState } from 'common/mirrorFrame'
import { t } from 'common/util'
import Style from './Toolbar.module.scss'

export default observer(function MirrorFrameControl({ onCollapse }: { onCollapse(): void }) {
  const [frame, setFrame] = useState<MirrorFrameState>()
  useEffect(() => {
    let previous: MirrorFrameState | undefined
    const off = main.on('mirrorFrameChanged', (next: MirrorFrameState) => {
      if (previous && (next.windowId !== previous.windowId || next.borderless !== previous.borderless)) {
        void main.mirrorOpacity().catch(console.error)
      }
      previous = next
      setFrame(next)
    })
    void main.mirrorFrame().catch(console.error)
    return off
  }, [])
  if (!frame) return null
  const toggle = () => {
    onCollapse()
    void main.mirrorFrame({ windowId: frame.windowId, action: frame.borderless ? 'exit' : 'enter' }).catch(console.error)
  }
  if (!frame.borderless) return <button type="button" data-enter-borderless=""
    className={Style.enterBorderless} onClick={toggle}>{t('mirrorFrameHide')}</button>

  // Keep the controls outside the hidden, inert tools panel and the phone input surface.
  return createPortal(<FrameBar key={frame.windowId} windowId={frame.windowId} onExit={toggle} />, document.body)
})

const FrameBar = observer(function FrameBar({ windowId, onExit }: { windowId: number; onExit(): void }) {
  const pointer = useRef<number | null>(null)
  useLayoutEffect(() => {
    document.documentElement.dataset.mirrorBorderless = ''
    const cancel = () => {
      if (pointer.current === null) return
      pointer.current = null
      void main.mirrorFrame({ windowId, action: 'end' }).catch(console.error)
    }
    window.addEventListener('blur', cancel)
    return () => {
      cancel()
      window.removeEventListener('blur', cancel)
      delete document.documentElement.dataset.mirrorBorderless
    }
  }, [windowId])

  const drag = (action: 'move' | 'resize' | 'drag', event: PointerEvent<HTMLElement>) => {
    event.stopPropagation()
    void main.mirrorFrame({ windowId, action, x: event.screenX, y: event.screenY }).catch(console.error)
  }
  const end = (event: PointerEvent<HTMLElement>) => {
    if (pointer.current !== event.pointerId) return
    pointer.current = null
    void main.mirrorFrame({ windowId, action: 'end' }).catch(console.error)
  }
  const handle = (action: 'move' | 'resize') => ({
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!event.isPrimary || event.button !== 0 || pointer.current !== null) return
      event.currentTarget.setPointerCapture(event.pointerId)
      pointer.current = event.pointerId
      drag(action, event)
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (pointer.current === event.pointerId) drag('drag', event)
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  })
  const resize = (action: 'grow' | 'shrink') => {
    void main.mirrorFrame({ windowId, action }).catch(console.error)
  }
  return <div className={Style.frameBar}>
    <div data-move-mirror="" role="img" aria-label={t('mirrorFrameMove')} title={t('mirrorFrameMove')}
      className={Style.move} {...handle('move')}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M2 10h16M10 2v16M5 7l-3 3 3 3m10-6 3 3-3 3M7 5l3-3 3 3M7 15l3 3 3-3" />
      </svg>
    </div>
    <button type="button" data-resize-mirror="" aria-label={t('mirrorFrameResize')} title={t('mirrorFrameResize')}
      className={Style.resize} {...handle('resize')}
      onClick={event => { if (event.detail === 0) resize('grow') }}
      onKeyDown={event => {
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        resize(event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 'grow' : 'shrink')
      }}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10V3h7M17 10v7h-7M3 3l14 14" /></svg>
    </button>
    <button type="button" data-exit-borderless="" aria-label={t('mirrorFrameRestore')} title={t('mirrorFrameShortcut')}
      aria-keyshortcuts="Control+Shift+B Meta+Shift+B" onClick={onExit}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="3" width="16" height="14" rx="2" /><path d="M2 7h16" /></svg>
      <span>{t('mirrorFrameRestore')}</span>
    </button>
  </div>
})
