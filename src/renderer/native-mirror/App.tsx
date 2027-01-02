import { selectWorkflowEmulator } from '../../common/automation/workflowEmulator'
import { observer } from 'mobx-react-lite'
import { AutomationFrameSource } from '../lib/AutomationFrameSource'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AndroidDisplayPowerState, MirrorSession, NativeMirrorFrame, NativeMirrorInfo, NativeMirrorInput } from 'common/types'
import { t } from 'common/util'
import H264Decoder from '../screencast/lib/H264Decoder'
import MirrorCrop from '../screencast/components/MirrorCrop'
import { framePoint } from '../screencast/lib/pointerPosition'
import { isFileDrop, notify } from 'share/renderer/lib/util'
import { installDroppedApks } from '../lib/util'
import Style from './App.module.scss'
import StatusStyle from '../components/MirrorStatus.module.scss'
import { presetLabel } from './AndroidQuality'
import type { AndroidQuality } from 'common/androidQuality'
import Toolbar from './Toolbar'
import IosSetup from './IosSetup'
import StatusCard, { StatusIcon } from '../components/MirrorStatus'
import MirrorMediaDrop from '../components/MirrorMediaDrop'
import { NativeInputFlow } from './NativeInputFlow'
import NativeKeyboard, { type KeyboardHandle } from './NativeKeyboard'

function statusLabel(state: string, issue?: MirrorSession['connectionIssue'], wasConnected = false) {
  switch (state) {
    case 'authorizing': return t('plusAuthorizing')
    case 'waiting': return t('plusConnectionWaiting')
    case 'running': return t('plusNativeConnected')
    case 'disconnected': return t('plusNativeDisconnected')
    case 'error': return t(issue === 'ios-wda-stalled' ? 'iosSetupStalled' : issue === 'ios-wda-busy' ? 'iosSetupOccupied' : issue === 'ios-wda-update' ? 'plusIosWdaUpdateRequired' : issue === 'ios-cleanup-unknown' ? 'plusIosCleanupUnknown' : issue === 'ios-wda' ? wasConnected ? 'plusIosWdaLost' : 'plusIosWdaRequired' : issue === 'usb-access' ? 'plusAndroidUsbAccessError' : 'plusNativeError')
    default: return t('plusNativeStarting')
  }
}
export default observer(function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const paints = useRef({ count: 0, width: 0, height: 0 })
  const [quality, setQuality] = useState<AndroidQuality>({ requested: 'default' })
  const [preferenceStatus, setPreferenceStatus] = useState<MirrorSession['preferenceStatus']>()
  const [resetting, setResetting] = useState(false)
  const [qualityReset, setQualityReset] = useState(0)
  const toolsToggle = useRef<HTMLButtonElement>(null)
  const keyboard = useRef<KeyboardHandle>(null)
  const presented = useRef(false)
  const [info, setInfo] = useState<NativeMirrorInfo>()
  const [status, setStatus] = useState<MirrorSession['state']>('starting')
  const [displayPower, setDisplayPower] = useState<AndroidDisplayPowerState>()
  useEffect(() => main.on('androidDisplayPowerState', (state: AndroidDisplayPowerState) => setDisplayPower(state)), [])
  const [cleanupOnly, setCleanupOnly] = useState(false)
  const [error, setError] = useState('')
  const [connectionIssue, setConnectionIssue] = useState<MirrorSession['connectionIssue']>()
  const [videoMode, setVideoMode] = useState<MirrorSession['videoMode']>('screenshot')
  const [videoBusy, setVideoBusy] = useState(false)
  const [setupDialog, setSetupDialog] = useState<'recovery' | 'settings'>()
  const inputFlow = useRef<NativeInputFlow | null>(null)
  // A confirmed USB return loads a fresh document. Nothing in the old one
  // can resume input or publish another frame after this flag is set.
  const waitingForUsb = useRef(false)
  const invalidateFrames = useRef<((state: 'starting' | 'disconnected' | 'error') => void) | null>(null)
  const pendingPastes = useRef(0)
  const invokeInput = (input: NativeMirrorInput) => {
    if (input.type !== 'text' || !input.paste) return main.nativeMirrorInput(input)
    pendingPastes.current++
    return main.nativeMirrorInput(input).finally(() => { pendingPastes.current-- })
  }
  const cancelPaste = () => {
    inputFlow.current?.discardPastes()
    if (pendingPastes.current && !waitingForUsb.current) void main.nativeMirrorInput({ type: 'cancelPaste' }).catch(() => {})
  }
  const createInputFlow = () => new NativeInputFlow(invokeInput, () => setError('plusNativeInputError'))
  const touching = useRef(false)
  const pointer = useRef<number | null>(null)
  const touchEpoch = useRef<number | undefined>(undefined)
  const touchCrop = useRef<string | undefined>(undefined)
  const lastPoint = useRef({ x: 0, y: 0 })
  const target = info?.target
  const android = target?.platform === 'android'
  const temporaryAndroid = !!info?.temporaryAndroid
  const iosUsb = target?.platform === 'ios' && target.transport === 'usb'
  const interactive = android || iosUsb
  const canType = interactive && status === 'running' && !setupDialog && !cleanupOnly && error !== 'plusNativeDecodeError'
  useLayoutEffect(() => {
    // The canvas can already have keyboard focus when the session becomes ready.
    if (canType && document.activeElement === canvas.current) keyboard.current?.focus()
  }, [canType])
  const display = useRef<NativeMirrorInput['display']>(undefined)
  const reportFrame = () => display.current ? canvas.current ?? undefined : undefined
  const mappingDisplay = () => display.current
  const pointing = () => touching.current
  const title = info?.target.mirrorTitle || t('screencast')
  useEffect(() => preload.setTitle(title), [title])
  useEffect(() => {
    if (iosUsb && status === 'error' && (connectionIssue === 'ios-wda-stalled' || connectionIssue === 'ios-wda-busy' || (connectionIssue === 'ios-wda' && !presented.current))) {
      setSetupDialog(current => current ?? 'recovery')
    }
  }, [iosUsb, connectionIssue, status])
  const send = (input: NativeMirrorInput) => {
    if (waitingForUsb.current) return false
    const coordinate = input.type === 'scroll' || (input.type === 'touch' && ['down','move'].includes(input.action))
    if (coordinate && (!display.current || (android && !display.current.geometryEpoch))) return false
    if (android && input.type === 'touch' && input.action === 'move' && touchEpoch.current !== display.current?.geometryEpoch) return false
    const message = display.current ? { ...input, display: display.current } : input
    if (iosUsb) {
      return inputFlow.current!.send(message)
    }
    void invokeInput(message).catch(() => { if (!waitingForUsb.current) setError('plusNativeInputError') })
    return true
  }
  // React delegates wheel events passively. Only cancel scrolling after a
  // hit on the displayed phone image, including its current crop.
  useLayoutEffect(() => {
    const element = canvas.current
    if (!element || !canType) return
    const wheel = (event: WheelEvent) => {
      const p = framePoint(element, event)
      if (!p) return
      event.preventDefault()
      send({ type: 'scroll', ...p, dx: Math.max(-1, Math.min(1, -event.deltaX / 100)),
        dy: Math.max(-1, Math.min(1, -event.deltaY / 100)) })
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  })
  useEffect(() => {
    inputFlow.current = createInputFlow()
    let frames: AutomationFrameSource | undefined
    let active = true, id: string | undefined, usbInput = false, androidInput = false
    let androidUsb = false, pendingWait: string | undefined
    let connectionState: MirrorSession['state'] = 'starting'
    let pendingVideoPaint = false, videoPainted = false
    let decoder: H264Decoder | undefined
    let decoderGeometry: number | undefined
    let drawSequence = 0
    let hasFrame = false, lastFit = '', format = '', rotation = 0
    let frameTail = Promise.resolve(), generation = 0
    // A right-click read can outlive the displayed frame even if the session
    // stays running and the replacement frame has the same dimensions.
    const present = (next: NonNullable<NativeMirrorInput['display']>) => {
      if (!display.current || next.geometryEpoch !== display.current.geometryEpoch)
        keyboard.current?.cancel()
      const data = canvas.current?.dataset
      const angle = String(next.rotation)
      if ((data?.cropRotation !== undefined && data.cropRotation !== angle) ||
        (display.current && (display.current.width !== next.width || display.current.height !== next.height))) {
        if (data?.crop !== undefined || (touching.current && touchCrop.current !== undefined)) release()
        // Reject old coordinates until the crop observer restores the full view.
        if (data?.crop !== undefined) data.crop = ''
      }
      if (data && data.cropRotation !== angle) data.cropRotation = angle
      display.current = next
      return next
    }
    const terminal = () => waitingForUsb.current || ['error', 'disconnected', 'stopping'].includes(connectionState)
    const invalidate = (state: 'starting' | 'disconnected' | 'error') => {
      keyboard.current?.cancel()
      connectionState = state
      if (androidInput) {
        touching.current = false; pointer.current = null; touchEpoch.current = undefined
        drawSequence = 0
        paints.current.width = paints.current.height = 0
        setError('')
      }
      generation++; display.current = undefined; hasFrame = false; format = ''
      decoder?.destroy(); decoder = undefined; frameTail = Promise.resolve()
      frames?.reset(state)
    }
    invalidateFrames.current = invalidate
    const waitForUsb = () => {
      waitingForUsb.current = true
      frames?.dispose(); frames = undefined
      inputFlow.current?.dispose()
      invalidate('disconnected')
      setStatus('waiting')
    }
    const fitCanvas = () => {
      const element = canvas.current
      if (!active || !hasFrame || !element) return
      const rect = element.getBoundingClientRect()
      const vertical = Math.max(0, Math.round(window.innerHeight - rect.height))
      const horizontal = Math.max(0, Math.round(window.innerWidth - rect.width))
      const key = `${element.width}:${element.height}:${vertical}:${horizontal}`
      if (key === lastFit) return
      lastFit = key
      void main.nativeMirrorFit(element.width, element.height, vertical, horizontal).catch(() => {})
    }
    // Wrapped status text and platform titlebars change the non-video inset.
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(fitCanvas)
    if (canvas.current) observer?.observe(canvas.current)
    const release = () => {
      keyboard.current?.cancel()
      if (usbInput) inputFlow.current?.clearDeferredSwipe()
      if (touching.current) {
        touching.current = false; pointer.current = null
        if (usbInput) inputFlow.current?.send({ type: 'touch', action: 'cancel', ...lastPoint.current })
        else void main.nativeMirrorInput({ type: 'touch', action: 'cancel', ...lastPoint.current }).catch(() => {})
      }
    }
    const retirePresentation = () => {
      // A replacement decoder can paint the same dimensions and epoch.
      // Retire old observations and end the Android gesture at its last point.
      drawSequence = 0
      display.current = undefined
      frames?.reset()
      if (androidInput) release()
    }
    const pausePresentation = () => {
      retirePresentation()
      setError('plusNativeDecodeError')
    }
    const createDecoder = (geometryEpoch?: number) => {
      const epoch = generation
      let painted = false
      const instance = new H264Decoder(frame => {
      try {
        const element = canvas.current
        if (!active || terminal() || epoch !== generation || instance !== decoder || !element) return
        if (element.width !== frame.displayWidth || element.height !== frame.displayHeight) {
          element.width = frame.displayWidth; element.height = frame.displayHeight
        }
        hasFrame = true; fitCanvas()
        const context = element.getContext('2d')
        if (context) {
          context.drawImage(frame, 0, 0); presented.current = true
          if (androidInput) {
            drawSequence = frame.timestamp
            paints.current.count++
            paints.current.width = element.width
            paints.current.height = element.height
          }
          videoPainted = true
          setError(current => current === 'plusNativeDecodeError' ? '' : current)
          const displayed = present({ width: element.width, height: element.height, rotation, ...(geometryEpoch && { geometryEpoch }) })
          if (!painted && Number.isSafeInteger(frame.timestamp)) {
            painted = true
            void main.nativeMirrorAck(frame.timestamp, true).catch(() => {})
          }
          frames?.presented(displayed)
        }
      } finally { frame.close() }
    }, error => {
      console.error('Native video decode failed', error)
      if (active && !terminal() && epoch === generation && instance === decoder) {
        painted = false
        pausePresentation()
        if (usbInput) void main.nativeMirrorVideo(false, 'decode-error').catch(() => {})
      }
    }, () => {
      if (androidInput && active && !terminal() && epoch === generation && instance === decoder) {
        painted = false
        retirePresentation()
      }
    })
      return instance
    }
    const unsubscribeDraws = main.on('androidDrawRequest', (token: string) => {
      if (active && androidInput && frames)
        void main.androidDraws(token, drawSequence, paints.current.count).catch(() => {})
    })
    const unsubscribeFrame = main.on('nativeMirrorFrame', (packet: NativeMirrorFrame) => {
      if (!active || waitingForUsb.current || packet.sessionId !== id) return
      const epoch = generation
      let paintedPng = false
      frameTail = frameTail.then(async () => {
        if (!active || terminal() || epoch !== generation) return
        const nextFormat = packet.format || 'h264'
        if (packet.format === 'png' && pendingVideoPaint && videoPainted) return
        if (format !== nextFormat) {
          format = nextFormat
          if (!pendingVideoPaint) {
            keyboard.current?.cancel()
            display.current = undefined; frames?.reset(); decoder?.destroy(); decoder = undefined
          }
        }
        rotation = packet.rotation || 0
        if (packet.format === 'png') {
          const png = new Blob([new Uint8Array(packet.data)], { type: 'image/png' })
          const bitmap = await createImageBitmap(png)
          try {
            const element = canvas.current
            if (!active || terminal() || epoch !== generation || !element || (pendingVideoPaint && videoPainted)) return
            element.width = bitmap.width; element.height = bitmap.height
            const context = element.getContext('2d')
            if (context) {
              context.drawImage(bitmap, 0, 0); hasFrame = true; fitCanvas()
              presented.current = true; setError(current => current === 'plusNativeDecodeError' ? '' : current)
              const geometryEpoch = packet.geometryEpoch
              if (usbInput && display.current && geometryEpoch !== display.current.geometryEpoch) frames?.reset()
              const displayed = present({ width: bitmap.width, height: bitmap.height, rotation, ...(geometryEpoch && { geometryEpoch }) })
              paintedPng = true
              frames?.presented(displayed, png)
            }
          } finally { bitmap.close() }
        } else {
          if (packet.reset || !decoder || packet.geometryEpoch !== decoderGeometry) {
            if (androidInput) retirePresentation()
            else frames?.reset()
            decoder?.destroy()
            decoderGeometry = packet.geometryEpoch
            decoder = createDecoder(decoderGeometry)
          }
          if (packet.configuration) decoder.push(packet.configuration, { config: true, timestamp: packet.timestamp })
          // This native decoder uses the packet sequence as its output token.
          decoder.push(packet.data, { timestamp: packet.sequence, config: packet.config, keyFrame: packet.keyFrame })
        }
      }).catch(() => { if (active && !terminal() && epoch === generation) pausePresentation() })
        .finally(() => {
          if (!waitingForUsb.current) void main.nativeMirrorAck(packet.sequence, paintedPng ? 'png' : undefined).catch(() => {})
        })
    })
    const unsubscribeState = main.on('nativeMirrorState', (session: MirrorSession) => {
      if (!id && session.state === 'waiting') pendingWait = session.id
      if (active && session.id === id) {
        if (waitingForUsb.current && !session.cleanupOnly) return
        if (androidUsb && session.state === 'waiting' && !session.cleanupOnly) return waitForUsb()
        if (androidUsb && session.state === 'starting') setDisplayPower(undefined)
        if (session.state !== 'running' || session.cleanupOnly) keyboard.current?.cancel()
        if (usbInput && (session.state === 'starting' || (session.state === 'running' && connectionState !== 'running'))) {
          touching.current = false; pointer.current = null
          inputFlow.current?.dispose(); inputFlow.current = createInputFlow()
          setError('')
        }
        if (usbInput && (session.state === 'disconnected' || session.state === 'error')) {
          touching.current = false; pointer.current = null; inputFlow.current?.dispose()
        }
        if (session.state !== connectionState && (session.state === 'error' || session.state === 'disconnected' || session.state === 'starting')) invalidate(session.state)
        connectionState = session.state
        const videoStarting = session.videoMode === 'video-starting'
        if (videoStarting && !pendingVideoPaint) videoPainted = false
        pendingVideoPaint = videoStarting
        if (session.quality) setQuality(session.quality)
        setPreferenceStatus(session.preferenceStatus)
        if (session.cleanupOnly) setCleanupOnly(true)
        setStatus(session.state); setConnectionIssue(session.cleanupOnly ? undefined : session.connectionIssue)
        setVideoMode(session.videoMode || 'screenshot')
      }
    })
    void (async () => {
      try {
        const value = await main.nativeMirrorInfo()
        if (!active) return
        id = value.id
        usbInput = value.target.platform === 'ios' && value.target.transport === 'usb'
        androidInput = value.target.platform === 'android'
        androidUsb = androidInput && value.target.transport === 'usb' && !value.temporaryAndroid
        setInfo(value)
        if (androidUsb && (value.state === 'waiting' || pendingWait === id)) return waitForUsb()
        if (!value.temporaryAndroid || selectWorkflowEmulator(value.target)) frames = new AutomationFrameSource(main, () => canvas.current)
        if (value.quality) setQuality(value.quality)
        setPreferenceStatus(value.preferenceStatus)
        connectionState = value.state
        setStatus(value.state); setConnectionIssue(value.connectionIssue)
        pendingVideoPaint = value.videoMode === 'video-starting'
        setVideoMode(value.videoMode || 'screenshot')
        await main.nativeMirrorOpen()
      } catch { if (active && !waitingForUsb.current) setStatus('error') }
    })()
    window.addEventListener('blur', release)
    return () => {
      active = false; invalidateFrames.current = null; frames?.dispose(); release(); inputFlow.current?.dispose(); decoder?.destroy(); unsubscribeFrame(); unsubscribeState()
      unsubscribeDraws()
      observer?.disconnect()
      window.removeEventListener('blur', release)
    }
  }, [])
  async function reconnect(restart = false) {
    if (waitingForUsb.current) return
    touching.current = false; pointer.current = null
    inputFlow.current?.dispose()
    invalidateFrames.current?.('starting')
    setError(''); setStatus('starting')
    try {
      await main.nativeMirrorOpen(restart)
    } catch { if (!waitingForUsb.current) setStatus('error') }
  }
  function point(event: { clientX: number; clientY: number }, clamp = false) {
    return canvas.current && framePoint(canvas.current, event, clamp)
  }
  function updatePointer(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!touching.current || pointer.current !== event.pointerId) return
    const data = canvas.current?.dataset
    const current = point(event, true)
    const stale = data?.crop !== touchCrop.current || data?.cropEditing !== undefined ||
      (!current && touchCrop.current !== undefined)
    if (event.type === 'pointermove' && !stale) {
      if (current) {
        lastPoint.current = current
        send({ type: 'touch', action: 'move', ...current })
      }
      return
    }
    touching.current = false; pointer.current = null
    const up = !stale && event.type === 'pointerup'
    const end = !stale && current || lastPoint.current
    if (!iosUsb && up && (end.x !== lastPoint.current.x || end.y !== lastPoint.current.y)) {
      send({ type: 'touch', action: 'move', ...end })
    }
    lastPoint.current = end
    send({ type: 'touch', action: up ? 'up' : 'cancel', ...end })
  }
  function resetPreference() {
    setResetting(true)
    void main.resetMirrorPreference().then(() => setQualityReset(value => value + 1))
      .catch(() => notify(t('mirrorPreferenceResetFailed'), { icon: 'error' }))
      .finally(() => setResetting(false))
  }
  const mediaDrop = <MirrorMediaDrop platform={info?.target.platform} temporary={temporaryAndroid}
    connected={status === 'running' && !cleanupOnly} />
  const recovery = displayPower === 'off-accepted' || displayPower === 'unconfirmed' ? ' ' + t('androidDisplayRecovery') : ''
  if (info && (cleanupOnly || (android && !temporaryAndroid && info.target.transport === 'usb' && status === 'waiting'))) {
    const stopping = status === 'stopping'
    const stop = () => {
      setCleanupOnly(true)
      setStatus('stopping')
      void main.stopMirrorSession(info.id).catch(() => setStatus('error'))
    }
    return <main className={`${Style.page} ${StatusStyle.theme}`}
      onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      {mediaDrop}
      <div className={StatusStyle.statusOverlay}>
        {cleanupOnly ? <StatusCard title={t(stopping ? 'plusSessionStopping' : 'plusSessionStopFailed')}
          description={(stopping ? '' : t('plusStopFailed')) + recovery} busy={stopping} setup={false} onRetry={stopping ? undefined : stop} /> :
          <StatusCard title={t('plusAndroidUsbWaiting')} description={t('plusAndroidUsbWaitHint') + recovery} busy setup={false}
            actions={<button className={StatusStyle.retryButton} type="button" data-action="cancel-usb-wait"
              onClick={stop}>{t('plusCancelWait')}</button>} />}
      </div>
    </main>
  }
  const failed = status === 'error' || status === 'disconnected'
  const restore = android && failed && quality.working && quality.working !== quality.requested ? quality.working : undefined
  const setup = status === 'error' && connectionIssue === 'ios-wda' && !presented.current
  const decoding = status === 'running' && error === 'plusNativeDecodeError'
  const statusTitle = setup ? t('plusIosNotReady') : failed ? t(presented.current ? 'plusConnectionInterrupted' : 'plusConnectionFailed') : decoding ? t('plusVideoRecovering') : t('plusNativeStarting')
  return <main className={`${Style.page} ${StatusStyle.theme} ${interactive ? Style.interactive : ''}`}
    onPointerDownCapture={event => {
      if (event.target === canvas.current && !point(event)) {
        // The canvas is focusable. Its letterbox must not redirect typing to the phone.
        event.preventDefault()
        event.stopPropagation()
        return
      }
      keyboard.current?.cancel()
    }}
    onClickCapture={event => {
      if (toolsToggle.current?.contains(event.target as Node)) keyboard.current?.cancel()
    }}
    onDragOver={event => { if (android && isFileDrop(event)) event.preventDefault() }}
    onDrop={event => {
      if (!android || event.defaultPrevented || !event.dataTransfer.files.length) return
      event.preventDefault()
      if (temporaryAndroid || waitingForUsb.current) return
      const apks = Array.from(event.dataTransfer.files).filter(file => file.name.toLowerCase().endsWith('.apk'))
      if (!apks.length) notify(t('apkDropUnsupported'), { icon: 'error' })
      else if (status !== 'running') notify(t('apkDropNotConnected'), { icon: 'error' })
      else void installDroppedApks(apks)
    }}>
    {mediaDrop}
    {iosUsb && setupDialog && <IosSetup repairing={connectionIssue === 'ios-wda-stalled'}
      dismissWhenIdle={setupDialog === 'recovery' && status === 'running'}
      onClose={() => setSetupDialog(undefined)} onReady={() => { setSetupDialog(undefined); void reconnect() }} />}
    {!setupDialog && (!interactive || status !== 'running' || decoding) && <div className={!interactive && status === 'running' && !decoding ? undefined : StatusStyle.statusOverlay}>
      {interactive || status !== 'running' || decoding ? <StatusCard title={statusTitle}
        description={temporaryAndroid && failed ? t(info?.temporaryAndroid?.transport === 'emulator' ? 'plusEmulatorReselect' : 'plusWirelessReselect') : android && failed && quality.failure ?
          t(quality.failure === 'timeout' ? 'androidQualityTimeout' : 'androidQualityFailed', { name: presetLabel(quality.requested) }) :
          decoding ? t('plusNativeDecodeError') + recovery : failed || status === 'authorizing' || status === 'waiting' ? statusLabel(status, connectionIssue, presented.current) + recovery : t('plusConnectionWaiting')}
        busy={!failed} setup={setup}
        recovery={<>
          {restore && restore !== 'default' && <button type="button" className={StatusStyle.retryButton} onClick={() => {
            void main.androidQuality(restore).catch(() => notify(t('androidQualityBusy'), { icon: 'error' }))
          }}>{t('androidQualityRestore', { name: presetLabel(restore) })}</button>}
          {android && failed && quality.requested !== 'default' && <button className={StatusStyle.retryButton}
            type="button" disabled={resetting} onClick={resetPreference}>{t('mirrorPreferenceReset')}</button>}
        </>}
        onRetry={failed && !temporaryAndroid ? () => connectionIssue === 'ios-wda-stalled' ? setSetupDialog('recovery') : void reconnect() : undefined} /> :
        <div className={Style.receiverStatus} role={failed ? 'alert' : 'status'}>
          <strong>{info?.target.name || t('screencast')}</strong>
          <p>{statusLabel(status, connectionIssue, presented.current)}</p>
          {failed && <button type="button" onClick={() => void reconnect()}>{t('retry')}</button>}
        </div>}
    </div>}
    {error === 'plusNativeInputError' && status === 'running' && <div className={Style.inputNotice} role="alert">
      <StatusIcon />
      <span>{t('plusNativeInputError')}</span>
      {temporaryAndroid ? <span>{t(info?.temporaryAndroid?.transport === 'emulator' ? 'plusEmulatorReselect' : 'plusWirelessReselect')}</span> : <button className={StatusStyle.retryButton} type="button" onClick={() => void reconnect(true)}>{t('plusReconnectControl')}</button>}
    </div>}
    {android && <Toolbar temporaryAndroid={temporaryAndroid} capture={reportFrame} quality={quality} qualityReset={qualityReset} paints={paints} toggle={toolsToggle}
      usbDisplay={target.transport === 'usb' && !!target.androidUsbSource && !!target.androidAttachment &&
        !target.ambiguousIdentity && !target.transientIdentity}
      displayPower={displayPower}
      mappingDisplay={mappingDisplay} pointing={pointing}
      preferenceStatus={preferenceStatus} resetting={resetting} resetPreference={resetPreference}
      connected={status === 'running'} onKey={keyCode => send({ type: 'key', keyCode })} />}
    {iosUsb && <Toolbar capture={reportFrame} toggle={toolsToggle} mode={videoMode} busy={videoBusy || resetting}
      mappingDisplay={mappingDisplay} pointing={pointing}
      preferenceStatus={preferenceStatus} resetting={resetting} resetPreference={resetPreference}
      connected={status === 'running'} onVideo={enabled => {
        setVideoBusy(true)
        void main.nativeMirrorVideo(enabled).catch(() => setVideoMode('video-error')).finally(() => setVideoBusy(false))
      }} onHome={() => send({ type: 'key', keyCode: 3 })} onSetup={() => setSetupDialog(status === 'running' ? 'settings' : 'recovery')} />}
    {!interactive && status === 'running' && <MirrorCrop />}
    {canType &&
      <NativeKeyboard ref={keyboard} ios={!!iosUsb} send={send} cancelPaste={cancelPaste} focusTools={() => toolsToggle.current?.focus()} />}
    <canvas ref={canvas} width={480} height={800} className={Style.canvas} data-unavailable={status !== 'running'} tabIndex={interactive ? 0 : -1}
      onFocus={() => keyboard.current?.focus()}
      aria-label={t(interactive ? 'plusInteractiveScreen' : 'plusViewOnly')}
      aria-description={interactive ? t('mirrorToolbarShortcut') : undefined}
      title={interactive ? [t('mirrorToolbarShortcut'), t(android ? 'nativePasteAndroid' : 'screencastPasteHost')].join(' ') : undefined}
      onContextMenu={event => {
        if (!keyboard.current) return
        event.preventDefault()
        if ((event.button === 2 || event.ctrlKey) && !point(event)) return
        keyboard.current.menu(event.nativeEvent)
      }}
      onPointerDown={event => {
        if (keyboard.current && event.button === 2) {
          event.preventDefault()
          keyboard.current.focus()
          return
        }
        if (!interactive || status !== 'running' || !event.isPrimary || event.button !== 0) return
        const p = point(event); if (!p) return
        event.preventDefault()
        if (!send({ type: 'touch', action: 'down', ...p })) return
        keyboard.current?.focus(); event.currentTarget.setPointerCapture(event.pointerId)
        touchEpoch.current = display.current?.geometryEpoch
        touchCrop.current = canvas.current?.dataset?.crop
        touching.current = true; pointer.current = event.pointerId; lastPoint.current = p
      }}
      onPointerMove={updatePointer} onPointerUp={updatePointer}
      onPointerCancel={updatePointer} onLostPointerCapture={updatePointer}
      onKeyDown={event => {
        if (interactive && event.key === 'Tab' && event.shiftKey) {
          event.preventDefault()
          toolsToggle.current?.focus()
        }
      }} />
  </main>
})
