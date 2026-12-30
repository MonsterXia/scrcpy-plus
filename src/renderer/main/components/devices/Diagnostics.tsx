import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import type { DiagnosticStep, ITarget, MirrorPlatform, MirrorSession } from 'common/types'
import { t } from 'common/util'
import { troubleshooting } from '../help/troubleshooting'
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
    case 'appleUsb': return t('diagAppleUsb')
    case 'trust': return t('diagTrust')
    case 'metadata': return t('diagMetadata')
    case 'install': return t('diagInstall')
    case 'launch': return t('diagLaunch')
    case 'developer': return t('diagDeveloper')
    case 'wda': return t('diagWda')
    case 'replay': return t('diagReplay')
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
    case 'appleFailed': return t('diagAppleFailed')
    case 'noIos': return t('diagNoIos')
    case 'trustRequired': return t('plusIosTrustHint')
    case 'infoFailed': return t('diagInfoFailed')
    case 'tooOld': return t('diagTooOld')
    case 'manual': return t('diagManual')
    case 'developerOff': return t('diagDeveloperOff')
    case 'wdaMissing': return t('diagWdaMissing')
    case 'wdaInUse': return t('diagWdaInUse')
    case 'wdaOutdated': return t('diagWdaOutdated')
    case 'screenshotFallback': return t('diagScreenshotFallback')
    case 'versionOk': return t('diagVersionOk')
    case 'videoStarting': return t('diagVideoStarting')
  }
}

interface Props {
  openFor?: Ref<(platform: MirrorPlatform) => void>
  targets: ITarget[]
  sessions: MirrorSession[]
  active: boolean
  errors?: string[]
  unavailable?: boolean
}

export default observer(function Diagnostics({ targets, sessions, active, errors, unavailable, openFor }: Props) {
  const [platform, setPlatform] = useState<MirrorPlatform>()
  useImperativeHandle(openFor, () => setPlatform, [])
  const [attempt, retry] = useState(0)
  const picker = useRef<HTMLSelectElement>(null)
  const devices = targets.filter(device => device.platform === platform && device.transport !== 'receiver')
  const scope = JSON.stringify([active, platform, attempt, unavailable, platform && errors?.includes(platform),
    devices.map(d => [d.key, d.connectionId, d.connectionGeneration, d.transport, d.androidAttachment,
      d.platform === 'android' && d.androidUsbSource, d.ambiguousIdentity, d.state, d.model]),
    sessions.filter(s => s.platform === platform).map(s => [s.id, s.deviceKey, s.state, s.videoMode, s.connectionIssue]),
  ])
  // Distinct lifetimes even if the same list reappears after a disconnect.
  const request = useMemo(() => ({ scope }), [scope])
  const current = useRef(request)
  const [opening, setOpening] = useState<typeof request>()
  const [failed, setFailed] = useState<typeof request>()
  const [report, setReport] = useState<{ request: typeof request; steps: DiagnosticStep[]; selected?: number }>()
  useLayoutEffect(() => {
    current.current = request
    picker.current?.focus()
  }, [request])
  useEffect(() => {
    if (!platform || !active) return
    let cancelled = false
    const publish = (steps: DiagnosticStep[]) => { if (!cancelled) setReport({ request, steps }) }
    main.diagnoseDevices(platform).then(publish, () => publish([{ stage: 'identity', result: 'unknown' }]))
    return () => { cancelled = true }
  }, [platform, request, active])

  const latest = report?.request === request ? report : undefined
  // iPhone queries can finish on a newer USB inventory than the workspace.
  const changed = platform === 'ios' && latest?.steps.some(step => step.generation !== undefined &&
    devices.some(device => device.key === step.key && device.connectionGeneration !== step.generation))
  const steps: DiagnosticStep[] | undefined = changed
    ? [{ stage: 'appleUsb', result: 'reconnecting' }] : latest?.steps
  const selected = latest?.selected === undefined ? undefined : steps?.[latest.selected]
  const guide = platform && selected && troubleshooting(platform, selected)
  const keys = [...new Set(steps?.map(step => step.key).filter(Boolean))]
  function label(key: string) {
    const device = devices.find(d => d.key === key)
    const number = keys.indexOf(key) + 1
    const model = device?.model
    return model && device.platform !== 'ios' && model !== device.connectionId && model !== key
      ? t('diagDeviceModel', { number, model }) : t('diagDevice', { number })
  }
  function dismiss() { setPlatform(undefined); setReport(undefined) }
  function retest() { retry(value => value + 1) }
  async function open({ key, generation, action }: DiagnosticStep) {
    if (!key || !generation || !action || opening === request) return
    setOpening(request)
    try {
      if (action === 'focus') await main.focusMirror(key)
      else await main.openIosMirror(key, generation, action)
      if (current.current === request) dismiss()
    } catch { if (current.current === request) setFailed(request) }
    finally { if (current.current === request) setOpening(undefined) }
  }
  return <>
    <button type="button" data-action="diagnose" onClick={() => setPlatform('android')}>{t('diagTitle')}</button>
    {platform && active && <Dialog title={t('diagTitle')} size="wide" onDismiss={dismiss} closeLabel={t('close')}
      footer={<DialogFooter>
        <button type="button" data-action="retest" data-tone="primary" disabled={!steps} onClick={retest}>{t('plusRetry')}</button>
        <button type="button" data-action={steps ? 'close-diagnosis' : 'cancel-diagnosis'}
          onClick={dismiss}>{t(steps ? 'close' : 'cancel')}</button>
      </DialogFooter>}>
      <div className={Style.report} data-reading={!!guide}>
        <label>{t('diagScope')}
          <select ref={picker} value={platform} onChange={e => setPlatform(e.target.value as MirrorPlatform)}>
            <option value="android">{t('mcpAndroid')}</option>
            <option value="harmony">{t('mcpHarmony')}</option>
            <option value="ios">{t('mcpIphone')}</option>
          </select>
        </label>
        <p>{t('diagHint')}</p>
        {platform === 'ios' && <p>{t('diagOverview')}</p>}
        {failed === request && <p role="alert">{t('plusStartFailed')}</p>}
        {!steps && <p role="status">{t('diagWaiting')}</p>}
        <dl aria-live="polite">
          {steps?.map((step, index) => <div key={index} data-stage={step.stage} data-result={step.result}>
            <dt>{step.key && <small>{label(step.key)}</small>}{stageName(step.stage)}</dt>
            <dd>{advice(step)}
              {troubleshooting(platform, step) && latest && <div>
                <button type="button" data-action="troubleshoot" aria-haspopup="dialog"
                  onClick={() => setReport({ ...latest, selected: index })}>{t('guideOpen')}</button>
              </div>}
              {step.action && <div><button type="button" disabled={opening === request} data-open-ios={step.action}
                onClick={() => void open(step)}>
                {t(step.action === 'focus' ? 'plusOpenWindow' : step.action === 'prepare' ? 'diagPrepare' : 'diagScreenshots')}
              </button></div>}
            </dd>
          </div>)}
        </dl>
      </div>
      {selected && guide && latest && <Dialog size="wide" title={t('guideTitle', { stage: stageName(selected.stage) })}
        onDismiss={() => setReport({ ...latest, selected: undefined })} footer={<DialogFooter>
          <button type="button" data-action="help-retest" data-tone="primary" onClick={retest}>{t('guideRetest')}</button>
          <button type="button" data-action="help-back" onClick={() => setReport({ ...latest, selected: undefined })}>{t('back')}</button>
        </DialogFooter>}>
        <div className={Style.guide} data-help="troubleshooting" data-topic={guide.topic}
          tabIndex={0} role="region" aria-label={stageName(selected.stage)}>
          <strong>{platform === 'android' ? t('mcpAndroid') : t(platform === 'ios' ? 'mcpIphone' : 'mcpHarmony')}</strong>
          {selected.key && <span> · {t('diagDevice', { number: keys.indexOf(selected.key) + 1 })}</span>}
          <p>{advice(selected)}</p>
          <ol>{guide.checks.map((check, i) => <li key={i}>{check}</li>)}</ol>
          <p data-privacy="">{t('guideShare')}</p>
        </div>
      </Dialog>}
    </Dialog>}
  </>
})
