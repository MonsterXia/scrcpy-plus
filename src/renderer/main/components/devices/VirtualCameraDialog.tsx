// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { CameraRequest, CameraStatus } from 'common/virtualCamera'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './VirtualCameraDialog.module.scss'

interface Source { id: string; key: string; name: string }
type State = CameraStatus['state'] | 'checking' | 'unconfirmed'

function problem(state: State, mac: boolean) {
  switch (state) {
    case 'missing': return t(mac ? 'virtualCameraMacMissing' : 'virtualCameraMissing')
    case 'unsupported': return t(mac ? 'virtualCameraMacUnsupported' : 'virtualCameraUnsupported')
    case 'denied': return t(mac ? 'virtualCameraMacDenied' : 'virtualCameraDenied')
    case 'busy': return t('virtualCameraBusy')
    case 'failed':
    case 'unconfirmed': return t('virtualCameraFailed')
    case 'disconnected': return t('virtualCameraDisconnected')
  }
}

export default observer(function VirtualCameraDialog({ sources, close }: {
  sources: Source[]; close(): void
}) {
  const [state, setState] = useState<State>('checking')
  const [choice, setChoice] = useState<Source & { consent: boolean }>()
  const revision = useRef(0)
  const sharing = useRef(false)
  const output = state === 'starting' || state === 'active' || state === 'stopping'
  const canStop = output || state === 'unconfirmed'
  const pick = !canStop && state !== 'checking' && state !== 'missing' && state !== 'unsupported'
  const selected = sources.find(s => s.id === choice?.id && s.key === choice.key && s.name === choice.name)
  const mac = window.navigator.platform.startsWith('Mac')
  const error = problem(state, mac)

  function update(next: CameraStatus) {
    sharing.current = next.state === 'starting' || next.state === 'active'
    if (!sharing.current) setChoice(undefined)
    setState(next.state)
  }

  function request(action: CameraRequest) {
    const ticket = ++revision.current
    void main.virtualCamera(action).then(next => {
      if (ticket === revision.current) update(next)
    }).catch(() => {
      if (ticket !== revision.current) return
      if (action.command === 'status') return update({ state: 'failed' })
      // A lost reply can't confirm that output is off. Keep the stop action
      // available and retry on dismissal until the main process confirms.
      sharing.current = true
      setState('unconfirmed')
      if (action.command === 'start') void main.virtualCamera({ command: 'stop' }).then(next => {
        if (ticket === revision.current) update(next.state === 'idle' ? { state: 'failed' } : next)
      }).catch(() => {})
    })
  }

  useEffect(() => {
    // A stop or disconnect notification outranks any outstanding reply.
    const off = main.on('virtualCameraStatus', (next: CameraStatus) => {
      revision.current++
      update(next)
    })
    request({ command: 'status' })
    return () => {
      revision.current++
      off()
      if (sharing.current) void main.virtualCamera({ command: 'stop' }).catch(() => {})
    }
  }, [])
  useEffect(() => {
    if (!output && !selected) setChoice(undefined)
  }, [output, selected])

  function start() {
    if (!selected || !choice?.consent || sharing.current) return
    const { key, id } = selected
    update({ state: 'starting', key, id })
    request({ command: 'start', key, id })
  }

  function stop() {
    update({ state: 'stopping' })
    request({ command: 'stop' })
  }

  return <Dialog title={t('virtualCameraTitle')} onDismiss={close}
    footer={<DialogFooter>
      {pick && sources.length > 0 && <button type="button" data-tone="primary" data-action="start-camera"
        disabled={!selected || !choice?.consent} onClick={start}>{t('virtualCameraStart')}</button>}
      {canStop && <button type="button" data-tone="danger" data-action="stop-camera"
        disabled={state === 'stopping'} onClick={stop}>{t('cameraSharingStop')}</button>}
      <button type="button" onClick={close}>{t(canStop ? 'reviewRevoke' : 'close')}</button>
    </DialogFooter>}>
    <div className={Style.content} data-camera-state={state}>
      {state === 'checking' && <p role="status">{t('diagWaiting')}</p>}
      {error && <p role="alert">{error}</p>}
      {mac && !canStop && state !== 'unsupported' && <p>{t('virtualCameraMacGuide')}</p>}
      {pick && (sources.length ? <>
        <fieldset>
          <legend>{t('virtualCameraSource')}</legend>
          {sources.map(source => <label key={source.id}>
            <input type="radio" name="virtual-camera-source" data-camera-key={source.key}
              checked={source === selected} onChange={() => setChoice({ ...source, consent: false })} />
            {source.name}
          </label>)}
        </fieldset>
        <p>{t('virtualCameraPrivacy')}</p>
        <label>
          <input type="checkbox" data-camera-consent disabled={!selected} checked={!!selected && !!choice?.consent}
            onChange={event => selected && setChoice({ ...selected, consent: event.target.checked })} />
          {t('virtualCameraConsent')}
        </label>
      </> : <p>{t('virtualCameraEmpty')}</p>)}
      {output && <>
        <strong role="status">{state === 'active' ? t('virtualCameraActive') :
          t(state === 'starting' ? 'plusSessionStarting' : 'flowCancelling')}</strong>
        {choice && <p>{choice.name}</p>}
        {state === 'active' && <p>{t(mac ? 'virtualCameraMacMeeting' : 'virtualCameraMeeting')}</p>}
        {state !== 'stopping' && <p>{t('virtualCameraStopHint')}</p>}
      </>}
    </div>
  </Dialog>
})
