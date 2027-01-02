import { observer } from 'mobx-react-lite'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, type RefObject } from 'react'
import ToolbarIcon from 'share/renderer/components/ToolbarIcon'
import { t } from 'common/util'
import type { AndroidDisplayPowerState, MirrorDisplay, MirrorSession } from 'common/types'
import MappedKeys from '../screencast/components/MappedKeys'
import FloatingStyle from '../screencast/components/Toolbar.module.scss'
import MirrorToolsPanel, { MirrorToolsSelect } from '../screencast/components/MirrorToolsPanel'
import AndroidAudio from './AndroidAudio'
import DisplayPower from './DisplayPower'
import CopySelection from './CopySelection'
import Quality, { type PaintCounter } from './AndroidQuality'
import type { AndroidQuality } from 'common/androidQuality'
import ReportTools from '../components/ReportTools'
import MirrorPin from '../components/MirrorPin'
import ToolbarToggle from '../screencast/components/ToolbarToggle'

interface IosTools {
  mode: MirrorSession['videoMode']
  busy: boolean
  connected: boolean
  onVideo: (enabled: boolean) => void
  onHome: () => void
  onSetup: () => void
}

interface AndroidTools {
  temporaryAndroid?: boolean
  displayPower?: AndroidDisplayPowerState
  usbDisplay: boolean
  quality: AndroidQuality
  qualityReset: number
  paints: RefObject<PaintCounter>
  connected: boolean
  onKey: (keyCode: number) => void
}

export default observer(function Toolbar(props: (IosTools | AndroidTools) & {
  toggle: RefObject<HTMLButtonElement | null>
  capture: () => HTMLCanvasElement | undefined
  mappingDisplay: () => MirrorDisplay | undefined
  pointing: () => boolean
  preferenceStatus: MirrorSession['preferenceStatus']
  resetting: boolean
  resetPreference: () => void
}) {
  const ios = 'onSetup' in props ? props : undefined
  const temporaryAndroid = 'temporaryAndroid' in props && props.temporaryAndroid
  const { connected, toggle } = props
  const [copying, setCopying] = useState(false)
  const [switching, setSwitching] = useState(false)
  const busy = copying || switching || !!ios?.busy
  const mode = ios?.mode
  const panelId = ios ? 'ios-mirror-tools' : 'android-mirror-tools'
  const transitioning = busy || mode === 'video-starting'
  const [expanded, setExpanded] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const keyboardInteraction = useRef(false)
  useEffect(() => {
    if (!expanded || hovered || focused || busy) return
    const timer = setTimeout(() => setExpanded(false), 2000)
    return () => clearTimeout(timer)
  }, [expanded, hovered, focused, busy])

  return <div className={FloatingStyle.overlay}
    onMouseEnter={() => { setHovered(true) }}
    onMouseLeave={() => setHovered(false)}
    onPointerDownCapture={event => { keyboardInteraction.current = false; setFocused((event.target as HTMLElement).matches('select, input')) }}
    onFocusCapture={event => setFocused(keyboardInteraction.current || event.target.matches('select, input'))}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget) && !toggle.current?.contains(event.relatedTarget)) setFocused(false) }}
    onKeyDown={event => {
      keyboardInteraction.current = true; setFocused(true)
      if (event.key === 'Escape' && expanded) {
        event.preventDefault(); event.stopPropagation(); setExpanded(false); toggle.current?.focus()
      }
    }}>
    {createPortal(<div className={FloatingStyle.entry}>
      <ToolbarToggle ref={toggle} expanded={expanded}
        controls={panelId} onClick={() => setExpanded(!expanded)} />
    </div>, document.body)}
    <MirrorToolsPanel id={panelId} expanded={expanded}
      onCollapse={() => { setExpanded(false); toggle.current?.focus() }} footer={<>
      <MappedKeys connected={connected && !transitioning} ios={!!ios} frame={props.capture} display={props.mappingDisplay}
        pointing={props.pointing} request={main.nativeMirrorMappedKeys} collapse={() => setExpanded(false)} />
      {temporaryAndroid ?
        <span className={FloatingStyle.modeHint}>{t('mirrorSelectionUnsupported')}</span> : <>{'onKey' in props ?
      <>{props.usbDisplay && <DisplayPower active={expanded && connected} display={props.mappingDisplay}
          state={props.displayPower} busy={switching} setBusy={setSwitching} />}
        <CopySelection active={expanded && connected} busy={copying} setBusy={setCopying} />
        <AndroidAudio connected={connected} />
        <Quality key={props.qualityReset} quality={props.quality} paints={props.paints} connected={connected} expanded={expanded} /></> : ios && <>
      <span className={FloatingStyle.status} role="status"
        title={t(mode === 'video' ? 'plusIosVideoMode' : 'plusIosScreenshotMode')}>
        {transitioning ? t('plusSessionStarting') : mode === 'video' ? 'ReplayKit' : 'WDA'}
      </span>
      <MirrorToolsSelect label={t('plusIosMirrorMode')} disabled={transitioning || !connected}
        value={mode === 'video-starting' ? 'video' : mode || 'screenshot'}
        onChange={event => {
          ios.onVideo(event.currentTarget.value === 'video')
          if (!keyboardInteraction.current) setFocused(false)
        }}>
        {mode === 'video-error' && <option value="video-error" disabled>{t('plusIosChooseMode')}</option>}
        <option value="video">{t('plusIosVideoOption')}</option>
        <option value="screenshot">{t('plusIosScreenshotOption')}</option>
      </MirrorToolsSelect>
      {mode === 'video-error' && <p className={FloatingStyle.modeHint} role="alert">{t('plusIosVideoFailed')}</p>}
      {mode === 'screenshot' && <p className={FloatingStyle.modeHint}>{t('plusIosBroadcastHint')}</p>}
      <span className={FloatingStyle.modeHint}>{t('mirrorSelectionUnsupported')}</span>
    </>}
      {connected && <button type="button" data-reset-mirror-preference="" className={FloatingStyle.resetQuality}
        disabled={props.resetting || transitioning} onClick={props.resetPreference}>
        {t(ios ? 'mirrorModeReset' : 'mirrorPreferenceReset')}
      </button>}
      {props.preferenceStatus === 'temporary' && <p className={FloatingStyle.modeHint}>{t('mirrorPreferenceTemporary')}</p>}
      {props.preferenceStatus === 'failed' && <p role="alert" className={FloatingStyle.modeHint}>{t('settingsSaveFailed')}</p>}
    </>}</>}>
      {ios && <>
        <ToolbarIcon icon="circle" title={t('plusIosHome')} disabled={transitioning || !connected} onClick={ios.onHome} />
        <ToolbarIcon icon="setting" title={t('iosSetupTitle')} onClick={() => {
          toggle.current?.focus()
          setExpanded(false)
          ios.onSetup()
        }} />
      </>}
      {'onKey' in props && <>
        <ToolbarIcon icon="back" title={t('back')} disabled={!connected} onClick={() => props.onKey(4)} />
        <ToolbarIcon icon="circle" title={t('home')} disabled={!connected} onClick={() => props.onKey(3)} />
        <ToolbarIcon icon="volume" title={t('volumeUp')} disabled={!connected} onClick={() => props.onKey(24)} />
        <ToolbarIcon icon="volume-down" title={t('volumeDown')} disabled={!connected} onClick={() => props.onKey(25)} />
      </>}
      <MirrorPin />
      {!temporaryAndroid && <ReportTools source={connected} capture={() => connected ? props.capture() : undefined}
        collapse={() => setExpanded(false)} restoreFocus={() => toggle.current?.focus()} />}
    </MirrorToolsPanel>
  </div>
})
