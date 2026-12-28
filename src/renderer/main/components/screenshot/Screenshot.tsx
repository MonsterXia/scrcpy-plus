// SPDX-License-Identifier: MIT
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import { observer } from 'mobx-react-lite'
import UiImageViewer from '@scrcpy-plus/ui-image-viewer/react'
import type ImageViewer from '@scrcpy-plus/ui-image-viewer'
import base64 from '@scrcpy-plus/utilities/base64'
import convertBin from '@scrcpy-plus/utilities/convertBin'
import dataUrl from '@scrcpy-plus/utilities/dataUrl'
import download from '@scrcpy-plus/utilities/download'
import fileSize from '@scrcpy-plus/utilities/fileSize'
import loadImg from '@scrcpy-plus/utilities/loadImg'
import { t } from 'common/util'
import { notify } from 'share/renderer/lib/util'
import { toPng, writeImageClipboard } from '../../lib/util'
import store from '../../store'
import ScreenshotEditor from '../../../components/ScreenshotEditor'
import ScreenshotOcr from './ScreenshotOcr'
import styles from './Screenshot.module.scss'

const formats = {
  png: { mime: 'image/png', formatName: 'PNG', filename: 'screenshot.png' },
  jpeg: { mime: 'image/jpeg', formatName: 'JPEG', filename: 'screenshot.jpeg' },
} as const

type Frame = {
  encoded: string
  source: string
  format: (typeof formats)[keyof typeof formats]
  metadata: string
}

type CaptureState = {
  phase: 'idle' | 'capturing' | 'ready' | 'failed'
  frame: Frame | null
}

type Session = {
  targetKey: string
  disposed: boolean
  capturing: boolean
  copying: boolean
}

function isCurrent(session: Session) {
  return !session.disposed && session.targetKey === store.toolDevice?.key
}

function readDimensions(source: string) {
  return new Promise<{ width: number; height: number }>((resolve, reject) => {
    loadImg(source, (error, img) => {
      if (error || !img?.width || !img.height) {
        reject(error || new Error('Invalid screenshot dimensions'))
        return
      }
      resolve({ width: img.width, height: img.height })
    })
  })
}

async function capture(
  session: Session,
  publish: Dispatch<SetStateAction<CaptureState>>
) {
  if (session.capturing || !isCurrent(session)) return

  session.capturing = true
  publish(({ frame }) => ({ phase: 'capturing', frame }))

  try {
    const encoded = await main.screencap(session.targetKey)
    if (!isCurrent(session)) return

    const format = encoded.startsWith('iVBORw0KGgo')
      ? formats.png
      : formats.jpeg
    const source = dataUrl.stringify(encoded, format.mime)
    const { width, height } = await readDimensions(source)
    if (!isCurrent(session)) return

    const size = fileSize(base64.decode(encoded).length)
    const metadata = `${width}×${height} · ${format.formatName} · ${size}B`
    publish({ phase: 'ready', frame: { encoded, source, format, metadata } })
  } catch {
    if (isCurrent(session)) publish({ phase: 'failed', frame: null })
  } finally {
    session.capturing = false
  }
}

export default observer(function Screenshot() {
  const targetKey = store.toolDevice?.key
  return <ScreenshotPanel key={targetKey} targetKey={targetKey} />
})

const ScreenshotPanel = observer(function ScreenshotPanel({
  targetKey,
}: {
  targetKey?: string
}) {
  const [{ phase, frame }, setCapture] = useState<CaptureState>({
    phase: 'idle',
    frame: null,
  })
  const [editing, setEditing] = useState<{ frame: Frame; mode: 'annotate' | 'ocr' }>()
  const [copying, setCopying] = useState(false)
  const activeSession = useRef<Session>(null)
  const viewer = useRef<ImageViewer>(null)

  useEffect(() => {
    if (!targetKey) return

    const session = {
      targetKey,
      disposed: false,
      capturing: false,
      copying: false,
    }
    activeSession.current = session
    void capture(session, setCapture)

    return () => {
      session.disposed = true
      activeSession.current = null
    }
  }, [targetKey])

  function saveFrame() {
    const session = activeSession.current
    if (!frame || !session || !isCurrent(session)) return

    const { encoded, format } = frame
    download(convertBin(encoded, 'Blob'), format.filename, format.mime)
  }

  async function copyFrame() {
    const session = activeSession.current
    if (!frame || !session || session.copying || !isCurrent(session)) return

    session.copying = true
    setCopying(true)
    try {
      const png =
        frame.format === formats.png
          ? frame.encoded
          : dataUrl.parse(await toPng(frame.source))!.data
      if (!isCurrent(session)) return

      await writeImageClipboard(png, formats.png.mime)
      if (isCurrent(session)) notify(t('copied'), { icon: 'success' })
    } catch {
      if (isCurrent(session)) notify(t('commonErr'), { icon: 'error' })
    } finally {
      session.copying = false
      if (isCurrent(session)) setCopying(false)
    }
  }

  const viewActions: {
    icon: string
    label: string
    run: (viewer: ImageViewer) => void
  }[] = [
    {
      icon: 'rotate-left',
      label: t('rotateLeft'),
      run: (view) => view.rotate(-90),
    },
    {
      icon: 'rotate-right',
      label: t('rotateRight'),
      run: (view) => view.rotate(90),
    },
    { icon: 'zoom-in', label: t('zoomIn'), run: (view) => view.zoom(0.1) },
    { icon: 'zoom-out', label: t('zoomOut'), run: (view) => view.zoom(-0.1) },
    { icon: 'original', label: t('actualSize'), run: (view) => view.zoomTo(1) },
    { icon: 'reset', label: t('reset'), run: (view) => view.reset() },
  ]
  const busy = phase === 'capturing'
  let emptyTitle = t('workspaceNoScreenshot')
  if (busy) emptyTitle = t('workspaceLoading')
  else if (!targetKey) emptyTitle = t('targetNotConnected')

  return (
    <div className={styles.panel} data-screenshot aria-busy={busy}>
      <header className={styles.intro}>
        <div>
          <h1>{t('screenshot')}</h1>
          <p>{t('workspaceScreenshotHint')}</p>
        </div>
        <button
          className={`${styles.action} ${styles.capture}`}
          type="button"
          data-action="capture"
          disabled={!targetKey || busy}
          onClick={() => {
            setEditing(undefined)
            if (activeSession.current)
              void capture(activeSession.current, setCapture)
          }}
        >
          <span className="icon-refresh" aria-hidden="true" />
          {t('recapture')}
        </button>
      </header>

      <div>
        <div className={styles.controls}>
          <div
            className={styles.actions}
            role="group"
            aria-label={t('workspaceExport')}
          >
            <button
              className={styles.action}
              type="button"
              disabled={!frame}
              title={t('markOriginal')}
              onClick={saveFrame}
            >
              <span className="icon-save" aria-hidden="true" />
              {t('save')}
            </button>
            <button
              className={styles.action}
              type="button"
              disabled={!frame || copying}
              onClick={copyFrame}
            >
              {t('copy')}
            </button>
            <button
              className={styles.action}
              type="button"
              data-action="annotate"
              disabled={!frame || busy}
              onClick={() => { if (frame) setEditing({ frame, mode: 'annotate' }) }}
            >
              {t('markTitle')}
            </button>
            <button
              className={styles.action}
              type="button"
              data-action="ocr"
              disabled={!frame || busy}
              onClick={() => { if (frame) setEditing({ frame, mode: 'ocr' }) }}
            >
              {t('ocrTitle')}
            </button>
          </div>
          <div
            className={styles.actions}
            role="group"
            aria-label={t('workspaceImageView')}
          >
            {viewActions.map(({ icon, label, run }) => (
              <button
                className={styles.action}
                key={icon}
                type="button"
                title={label}
                aria-label={label}
                disabled={!frame}
                onClick={() => {
                  if (viewer.current) run(viewer.current)
                }}
              >
                <span className={`icon-${icon}`} aria-hidden="true" />
              </button>
            ))}
          </div>
          {frame && <span className={styles.details}>{frame.metadata}</span>}
        </div>
        {phase === 'failed' && (
          <div className={styles.failure} role="alert">
            {t('workspaceScreenshotFailed')}
          </div>
        )}
      </div>

      {editing && editing.frame === frame && !busy && (
        editing.mode === 'ocr'
          ? <ScreenshotOcr source={frame.source} dismiss={() => setEditing(undefined)} />
          : <ScreenshotEditor source={frame.source} dismiss={() => setEditing(undefined)} />
      )}
      <div className={styles.stage}>
        {frame ? (
          <UiImageViewer
            className={styles.viewer}
            image={frame.source}
            onCreate={(instance) => {
              viewer.current = instance
            }}
          />
        ) : (
          <div className={styles.placeholder} role="status">
            <span className="icon-camera" aria-hidden="true" />
            <h2>{emptyTitle}</h2>
            <p>
              {targetKey
                ? t('workspaceScreenshotHint')
                : t('workspaceConnectToStart')}
            </p>
          </div>
        )}
      </div>
    </div>
  )
})
