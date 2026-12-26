import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import type { DiagnosticStep, ITarget, MirrorPlatform, MirrorSession } from 'common/types'
import { t } from 'common/util'
import Style from './Diagnostics.module.scss'

function stageName(stage: DiagnosticStep['stage']) {
  switch (stage) {
    case 'usb': return t('diagUsb')
    case 'adb': return t('diagAdb')
    case 'identity': return t('diagIdentity')
    case 'hdc': return t('diagHdc')
    case 'debug': return t('diagDebug')
    case 'control': return t('diagControl')
    case 'capture': return t('diagCapture')
    case 'paint': return t('diagPaint')
  }
}

function advice({ result, count }: DiagnosticStep) {
  switch (result) {
    case 'listed': return t('diagListed', { count })
    case 'noServer': return t('diagNoServer')
    case 'busy': return t('diagBusy')
    case 'denied': return t('diagDenied')
    case 'timeout': return t('diagTimeout')
    case 'unknown': return t('diagUnknown')
    case 'enumerated': return t('diagEnumerated')
    case 'authorized': return t('diagAuthorized')
    case 'unauthorized': return t('plusDebugAuthorizationHint')
    case 'offline': return t('plusOfflineHint')
    case 'ambiguous': return t('diagAmbiguous')
    case 'noPhone': return t('diagNoPhone')
    case 'unchecked': return t('diagUnchecked')
    case 'confirmed': return t('diagConfirmed')
    case 'hdcFailed': return t('diagHdcFailed')
    case 'noHdcDevice': return t('diagNoHdc')
    case 'debugFailed': return t('diagDebugFailed')
    case 'controlFailed': return t('diagControlFailed')
    case 'captureFailed': return t('diagCaptureFailed')
    case 'jpegFallback': return t('diagJpegFallback')
    case 'noPaint': return t('diagNoPaint')
    case 'awaitingPaint': return t('diagAwaitingPaint')
    case 'reconnecting': return t('diagReconnecting')
  }
}

interface Props {
  targets: ITarget[]
  sessions: MirrorSession[]
  active: boolean
}

export default observer(function Diagnostics({ targets, sessions, active }: Props) {
  const [platform, setPlatform] = useState<MirrorPlatform>()
  const [attempt, retry] = useState(0)
  const [report, setReport] = useState<{ scope: string; steps: DiagnosticStep[] }>()
  const devices = targets.filter(device => device.platform === platform && device.transport !== 'receiver')
  const scope = JSON.stringify([active, platform, attempt,
    devices.map(d => [d.key, d.connectionGeneration, d.state, d.model]),
    sessions.filter(s => s.platform === platform).map(s => [s.id, s.state, s.videoMode]),
  ])
  useEffect(() => {
    if (!platform || !active) return
    let cancelled = false
    const publish = (steps: DiagnosticStep[]) => { if (!cancelled) setReport({ scope, steps }) }
    main.diagnoseDevices(platform).then(publish, () => publish([{ stage: 'identity', result: 'unknown' }]))
    return () => { cancelled = true }
  }, [platform, scope, active])

  const steps = report?.scope === scope ? report.steps : undefined
  const keys = [...new Set(steps?.map(step => step.key).filter(Boolean))]
  function label(key: string) {
    const device = devices.find(d => d.key === key)
    const number = keys.indexOf(key) + 1
    const model = device?.model
    return model && device.platform !== 'ios' && model !== device.connectionId && model !== key
      ? t('diagDeviceModel', { number, model }) : t('diagDevice', { number })
  }
  function dismiss() { setPlatform(undefined); setReport(undefined) }
  return <>
    <button type="button" data-action="diagnose" onClick={() => setPlatform('android')}>{t('diagTitle')}</button>
    {platform && active && <Dialog title={t('diagTitle')} onDismiss={dismiss} closeLabel={t('close')}
      footer={<DialogFooter>
        <button type="button" data-action="retest" data-tone="primary" disabled={!steps} onClick={() => retry(attempt + 1)}>{t('plusRetry')}</button>
        <button type="button" onClick={dismiss}>{t('close')}</button>
      </DialogFooter>}>
      <div className={Style.report}>
        <label>{t('diagScope')}
          <select value={platform} onChange={e => setPlatform(e.target.value as MirrorPlatform)}>
            <option value="android">{t('mcpAndroid')}</option>
            <option value="harmony">{t('mcpHarmony')}</option>
          </select>
        </label>
        <p>{t('diagHint')}</p>
        {!steps && <p role="status">{t('diagWaiting')}</p>}
        <dl aria-live="polite">
          {steps?.map((step, index) => <div key={index} data-stage={step.stage} data-result={step.result}>
            <dt>{step.key && <small>{label(step.key)}</small>}{stageName(step.stage)}</dt>
            <dd>{advice(step)}</dd>
          </div>)}
        </dl>
      </div>
    </Dialog>}
  </>
})
