import { observer } from 'mobx-react-lite'
import { createPortal } from 'react-dom'
import { UiToolbarSeparator } from '@scrcpy-plus/ui-toolbar/react'
import ToolbarIcon from 'share/renderer/components/ToolbarIcon'
import MirrorToolsPanel, { MirrorToolsSelect } from './MirrorToolsPanel'
import { t } from 'common/util'
import Style from './Toolbar.module.scss'
import ReportTools from '../../components/ReportTools'
import MirrorPin from '../../components/MirrorPin'
import ToolbarToggle from './ToolbarToggle'
import MappedKeys from './MappedKeys'
import store from '../store'
import download from '@scrcpy-plus/utilities/download'
import { Fragment, useEffect, useRef, useState } from 'react'

const AUTO_HIDE_DELAY = 2000

export default observer(function Toolbar() {
  const { session } = store
  const screencastClient = session?.client
  const [expanded, setExpanded] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const [hovered, setHovered] = useState(false)
  const [editing, setEditing] = useState(false)
  const keyboardInteraction = useRef(false)
  const [captureStatus, setCaptureStatus] = useState<{
    codec: 'H.264' | 'JPEG' | null
    fps: number | null
    upgrading: boolean
    canRetryVideo: boolean
  }>({ codec: null, fps: null, upgrading: false, canRetryVideo: false })

  useEffect(() => {
    if (!expanded || hovered || editing) return
    const timer = setTimeout(() => setExpanded(false), AUTO_HIDE_DELAY)
    return () => clearTimeout(timer)
  }, [expanded, hovered, editing])

  useEffect(() => {
    if (!expanded || !screencastClient) return
    let previous = screencastClient.getCaptureStats()
    let previousTime = performance.now()
    setCaptureStatus({ ...previous, fps: null })
    const timer = setInterval(() => {
      const current = screencastClient.getCaptureStats()
      const now = performance.now()
      const elapsed = now - previousTime
      setCaptureStatus({
        codec: current.codec,
        upgrading: current.upgrading,
        canRetryVideo: current.canRetryVideo,
        fps:
          current.codec &&
          current.generation === previous.generation &&
          elapsed > 0
            ? (Math.max(0, current.frames - previous.frames) * 1000) / elapsed
            : null,
      })
      previous = current
      previousTime = now
    }, 1000)
    return () => clearInterval(timer)
  }, [expanded, screencastClient])

  function saveScreenshot() {
    screencastClient?.canvas.toBlob(blob => {
      if (blob) download(blob, 'screenshot.png', 'image/png')
    }, 'image/png')
  }

  function changeFullscreen() {
    if (!screencastClient) return
    const { canvas } = screencastClient
    const document = canvas.ownerDocument
    const operation = document.fullscreenElement
      ? document.exitFullscreen()
      : (canvas.parentElement ?? canvas).requestFullscreen()
    void operation.catch(console.error)
  }

  const deviceButtons = [
    [
      { icon: 'power', title: t('power'), code: 18 },
      { icon: 'volume', title: t('volumeUp'), code: 16 },
      { icon: 'volume-down', title: t('volumeDown'), code: 17 },
    ],
    [
      { icon: 'back', title: t('back'), code: 2 },
      { icon: 'circle', title: t('home'), code: 1 },
    ],
  ]

  return (
    <div
      className={Style.overlay}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onPointerDownCapture={(event) => {
        keyboardInteraction.current = false
        setEditing(
          (event.target as HTMLElement).matches('select, input, textarea'),
        )
      }}
      onFocusCapture={(event) => {
        setEditing(
          keyboardInteraction.current ||
            event.target.matches('select, input, textarea'),
        )
      }}
      onBlurCapture={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget) &&
          !toggle.current?.contains(event.relatedTarget)
        )
          setEditing(false)
      }}
      onKeyDownCapture={() => {
        keyboardInteraction.current = true
        setEditing(true)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) {
          event.preventDefault()
          event.stopPropagation()
          setExpanded(false)
          toggle.current?.focus()
        }
      }}
    >
      {createPortal(
        <div className={Style.entry}>
          <ToolbarToggle ref={toggle} expanded={expanded}
            controls="screencast-tools" onClick={() => setExpanded(value => !value)} />
        </div>,
        document.body,
      )}
      <MirrorToolsPanel id="screencast-tools" expanded={expanded}
        onCollapse={() => { setExpanded(false); toggle.current?.focus() }} footer={<>
        <MappedKeys connected={!!screencastClient} frame={() => screencastClient?.reportFrame()}
          display={() => screencastClient?.mappingDisplay()} request={value => main.screencastMappedKeys(value)}
          pointing={() => !!screencastClient?.pointing}
          collapse={() => setExpanded(false)} />
        <span
          className={Style.status}
          data-capture-status
          title={t('screencastStatusHint')}
        >
          <span>{captureStatus.codec || t('screencastWaiting')}</span>
          <span>
            {captureStatus.fps === null
              ? '—'
              : captureStatus.fps.toFixed(1)}{' '}
            FPS
          </span>
        </span>
        {screencastClient && captureStatus.codec === 'JPEG' && (
          <button
            type="button"
            className={Style.retryVideo}
            disabled={!captureStatus.canRetryVideo}
            title={t('screencastRetryVideoHint')}
            onClick={() => {
              void screencastClient.retryVideo()
              setCaptureStatus(status => ({ ...status, ...screencastClient.getCaptureStats() }))
            }}
          >
            {t(captureStatus.upgrading ? 'screencastSwitchingVideo' : 'screencastRetryVideo')}
          </button>
        )}
        <MirrorToolsSelect label={t('scale')} title={t('screencastScaleHint')} value={store.scale} disabled={!session || store.savingScale}
          onChange={event => {
            void store.setScale(Number(event.currentTarget.value))
            if (!keyboardInteraction.current) setEditing(false)
          }}>
          <option value="1">{t('screencastOriginalScale')}</option>
          <option value="0.5">{t('screencastSmoothScale')}</option>
        </MirrorToolsSelect>
        <button type="button" data-reset-mirror-preference="" className={Style.resetQuality}
          disabled={!session || store.savingScale} onClick={() => { void store.setScale(null) }}>
          {t('mirrorPreferenceReset')}
        </button>
        {store.scaleStatus !== 'saved' && <span role="status" className={Style.modeHint}>
          {t(store.scaleStatus === 'failed' ? 'settingsSaveFailed' : 'mirrorPreferenceTemporary')}
        </span>}
        {store.captureFailed && <span role="status" className={Style.modeHint}>{t('mirrorPreferenceRetry')}</span>}
        <span className={Style.modeHint}>{t('mirrorSelectionHarmony')}</span>
      </>}>
        {deviceButtons.map(group => (
          <Fragment key={group[0].icon}>
            {group.map(({ icon, title, code }) => (
              <ToolbarIcon key={code} icon={icon} title={title} disabled={!session}
                onClick={() => { if (session) void main.screencastKey(code) }} />
            ))}
            <UiToolbarSeparator />
          </Fragment>
        ))}
        <ToolbarIcon
          icon="camera"
          title={t('screenshot')}
          disabled={!session}
          onClick={saveScreenshot}
        />
        <UiToolbarSeparator />
        <MirrorPin />
        <ToolbarIcon
          icon="fullscreen"
          title={t('fullscreen')}
          disabled={!session}
          onClick={changeFullscreen}
        />
        <ReportTools source={screencastClient} capture={() => screencastClient?.reportFrame()}
          collapse={() => setExpanded(false)} restoreFocus={() => toggle.current?.focus()} />
      </MirrorToolsPanel>
    </div>
  )
})
