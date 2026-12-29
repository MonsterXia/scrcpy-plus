import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { autorun } from 'mobx'
import { t } from 'common/util'
import contextMenu from 'share/renderer/lib/contextMenu'
import { notify } from 'share/renderer/lib/util'
import StatusCard from '../../components/MirrorStatus'
import statusStyles from '../../components/MirrorStatus.module.scss'
import { fitWindow } from '../lib/fitWindow'
import type { CaptureState } from '../lib/ScreencastClient'
import ScreencastInput from '../lib/ScreencastInput'
import { framePoint } from '../lib/pointerPosition'
import type { CaptureSession } from '../store'
import styles from './Screencast.module.scss'

export default observer(function Screencast({ session }: { session: CaptureSession }) {
  const { target, client } = session
  const surface = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<CaptureState>('loading')

  useEffect(() => {
    preload.setTitle(target.mirrorTitle)
  }, [target.mirrorTitle])

  useEffect(() => client.subscribeState(setState), [client])

  useEffect(() => {
    const container = surface.current
    if (!container) return
    const { canvas } = client
    const lifetime = new AbortController()
    let input: ScreencastInput | undefined
    let detachSurface: (() => void) | undefined

    const offEdit = main.on('screencastEdit', (command: string) => {
      if (lifetime.signal.aborted || (command !== 'selectAll' && command !== 'delete')) return
      if (!input?.edit(command)) document.execCommand(command)
    })

    void client.ready.then(() => {
      if (lifetime.signal.aborted) return
      const keyboard = new ScreencastInput(
        canvas,
        action => client.input(action),
        () => notify(t('screencastInputFailed'), { icon: 'error' }),
      )
      input = keyboard
      const menuAction = (action: () => void) => () => {
        if (lifetime.signal.aborted) return
        keyboard.focus()
        action()
      }
      const openMenu = (event: MouseEvent) => {
        event.preventDefault()
        if (!framePoint(canvas, event)) return
        contextMenu(event, [
          { label: t('screencastCopy'), click: menuAction(() => keyboard.copy()) },
          { label: t('screencastCut'), click: menuAction(() => keyboard.copy(true)) },
          { label: t('screencastPaste'), click: menuAction(() => keyboard.paste()) },
          { type: 'separator' },
          { label: t('screencastPasteHost'), click: menuAction(() => keyboard.paste('host')) },
          { label: t('screencastPastePhone'), click: menuAction(() => keyboard.paste('phone')) },
        ])
      }

      const stopLabels = autorun(() => {
        canvas.title = [t('mirrorToolbarShortcut'), t('screencastKeyboardHint')].join(' ')
        keyboard.element.setAttribute('aria-label', t('screencastKeyboard'))
        keyboard.element.setAttribute('aria-description', t('mirrorToolbarShortcut'))
      })
      container.append(canvas)
      keyboard.mount(container)
      canvas.addEventListener('contextmenu', openMenu)
      const stopFitting = fitWindow(canvas, container)
      detachSurface = () => {
        stopLabels()
        stopFitting()
        canvas.removeEventListener('contextmenu', openMenu)
        keyboard.destroy()
        canvas.remove()
      }
    })

    return () => {
      lifetime.abort()
      offEdit()
      detachSurface?.()
    }
  }, [client])

  return (
    <div ref={surface} className={`${styles.container} ${statusStyles.theme}`}
      data-loading={state === 'loading'} data-failed={state === 'failed'}>
      {state !== 'ready' && <ScreencastStatus onRetry={state === 'failed' ? () => { void client.start() } : undefined} />}
    </div>
  )
})

export const ScreencastStatus = observer(function ScreencastStatus({
  onRetry, disconnected = false,
}: { onRetry?: () => void; disconnected?: boolean }) {
  return <div className={statusStyles.statusOverlay}>
    <StatusCard
      title={t(onRetry ? 'plusConnectionFailed' : disconnected ? 'plusSessionStopped' : 'plusNativeStarting')}
      description={t(onRetry ? 'screencastStartFailed' : 'plusConnectionWaiting')}
      busy={!onRetry}
      setup={false}
      onRetry={onRetry}
    />
  </div>
})
