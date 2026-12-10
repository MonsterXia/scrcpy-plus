// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { notify } from 'share/renderer/lib/util'
import WorkspaceDialog from '../workspace/WorkspaceDialog'
import type { OverviewToolProps } from './Overview'
import styles from './RemoteControllerModal.module.scss'

type Position = 'north' | 'west' | 'center' | 'east' | 'south'
type RemoteKey = {
  code: number
  label: () => string
  icon?: string
  position?: Position
}

const powerAndVolume: RemoteKey[] = [
  { code: 18, label: () => t('power'), icon: 'power' },
  { code: 17, label: () => t('volumeDown'), icon: 'volume-down' },
  { code: 16, label: () => t('volumeUp'), icon: 'volume' },
]
const directionKeys: RemoteKey[] = [
  { code: 2012, label: () => t('workspaceDirectionUp'), position: 'north' },
  { code: 2014, label: () => t('workspaceDirectionLeft'), position: 'west' },
  { code: 2016, label: () => t('ok'), position: 'center' },
  { code: 2015, label: () => t('workspaceDirectionRight'), position: 'east' },
  { code: 2013, label: () => t('workspaceDirectionDown'), position: 'south' },
]
const systemKeys: RemoteKey[] = [
  { code: 1, label: () => t('home'), icon: 'circle' },
  { code: 2, label: () => t('back'), icon: 'back' },
  { code: -1, label: () => t('appSwitch'), icon: 'square' },
]

type InputSession = { device: string; generation?: number; pending: boolean }

export default observer(function RemoteController({
  visible,
  onClose,
  deviceKey: device,
  connectionGeneration,
  isCurrentDevice,
}: OverviewToolProps) {
  const session = useRef<InputSession | null>(null)
  const [sending, setSending] = useState(false)

  useLayoutEffect(() => {
    session.current = visible && device ? { device, generation: connectionGeneration, pending: false } : null
    setSending(false)
    return () => {
      session.current = null
    }
  }, [visible, device, connectionGeneration])

  async function activate(code: number) {
    const current = session.current
    if (
      !visible ||
      !current ||
      current.pending ||
      !isCurrentDevice(current.device, current.generation)
    )
      return

    const ownsInput = () =>
      session.current === current && isCurrentDevice(current.device, current.generation)
    current.pending = true
    setSending(true)
    try {
      await main.inputKey(current.device, code, current.generation)
    } catch {
      if (ownsInput()) notify(t('commonErr'), { icon: 'error' })
    } finally {
      current.pending = false
      if (ownsInput()) setSending(false)
    }
  }

  function control({ code, label, icon, position }: RemoteKey) {
    const name = label()
    return (
      <button
        key={code}
        type="button"
        className={position ? styles.key + ' ' + styles[position] : styles.key}
        data-keycode={code}
        aria-label={name}
        title={name}
        disabled={!device || sending}
        onClick={() => void activate(code)}
      >
        {icon ? <span className={'icon-' + icon} aria-hidden="true" /> : name}
      </button>
    )
  }

  return (
    <WorkspaceDialog
      title={t('remoteController')}
      visible={visible}
      onClose={onClose}
    >
      <div className={styles.controller}>
        <p className={styles.hint}>
          {t(device ? 'workspaceRemoteDialogHint' : 'targetNotConnected')}
        </p>
        <div className={styles.keyStrip}>{powerAndVolume.map(control)}</div>
        <div className={styles.pad}>{directionKeys.map(control)}</div>
        <div className={styles.keyStrip}>{systemKeys.map(control)}</div>
      </div>
    </WorkspaceDialog>
  )
})
