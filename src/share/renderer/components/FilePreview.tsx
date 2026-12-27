// SPDX-License-Identifier: MIT
import ImageViewer from '@scrcpy-plus/ui-image-viewer'
import { observer } from 'mobx-react-lite'
import { useEffect, useRef, useState } from 'react'
import { t } from 'share/common/i18n'
import styles from './FilePreview.module.scss'

interface FileDetails {
  name: string
  directory?: boolean
  mime?: string | null
}

interface PreviewProps {
  file?: FileDetails | null
  url?: string
  autoPlay?: boolean
}

function previewKind(rawMime?: string | null) {
  const mime = rawMime?.split(';', 1)[0].trim().toLowerCase() ?? ''
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime.startsWith('video/')) return 'video'
  if (mime === 'application/pdf') return 'pdf'
  if (mime.startsWith('text/')) return 'text'
}

type Kind = NonNullable<ReturnType<typeof previewKind>>
const textLimit = 100_000

async function readText(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let text = ''
  try {
    while (text.length <= textLimit) {
      const { done, value } = await reader.read()
      if (done) {
        text += decoder.decode()
        break
      }
      // One extra UTF-16 unit distinguishes a full preview from a truncated one.
      const remaining = textLimit + 1 - text.length
      text += decoder.decode(value.subarray(0, remaining * 4), { stream: true })
    }
  } finally {
    await reader.cancel()
  }
  return text.length > textLimit ? text.slice(0, textLimit - 3) + '...' : text
}

const Status = observer(function Status({ reason = 'error' }: {
  reason?: 'empty' | 'unsupported' | 'error'
}) {
  const label = reason === 'empty' ? t('fileNotSelected')
    : reason === 'unsupported' ? t('noPreview') : t('commonErr')
  return <div className={styles.status} role="status">{label}</div>
})

function ReadableFile({ kind, url, name }: { kind: 'text' | 'pdf'; url: string; name: string }) {
  const [content, setContent] = useState<string>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const request = new AbortController()
    let pdf: string | undefined
    async function load() {
      const response = await fetch(url, { signal: request.signal })
      if (!response.ok) throw new Error('Read failed')
      if (kind === 'text') {
        const text = await readText(response)
        if (!request.signal.aborted) setContent(text)
        return
      }
      const bytes = await response.blob()
      const signature = await bytes.slice(0, 5).text()
      if (signature !== '%PDF-') throw new Error('Invalid PDF')
      if (request.signal.aborted) return
      // Only give Chromium's PDF viewer a local blob with a fixed content type.
      pdf = URL.createObjectURL(bytes.slice(0, bytes.size, 'application/pdf'))
      setContent(pdf)
    }
    void load().catch(() => { if (!request.signal.aborted) setFailed(true) })
    return () => {
      request.abort()
      if (pdf) URL.revokeObjectURL(pdf)
    }
  }, [kind, url])
  if (failed) return <Status />
  if (content === undefined) return null
  if (kind === 'text') return <pre className={styles.text}>{content}</pre>
  return <object className={styles.document} type="application/pdf" data={content} aria-label={name} />
}

function Picture({ url, name }: { url: string; name: string }) {
  const host = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const image = new Image()
    let viewer: ImageViewer | undefined
    const theme = () => document.body.classList.contains('-theme-with-dark-background') ? 'dark' : 'light'
    const colors = new MutationObserver(() => viewer?.setOption('theme', theme()))
    image.alt = name
    image.onload = () => {
      if (!host.current) return
      viewer = new ImageViewer(host.current, { image, zoomOnWheel: true, theme: theme() })
      colors.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    }
    image.onerror = () => setFailed(true)
    image.src = url
    return () => {
      image.onload = image.onerror = null
      colors.disconnect()
      viewer?.destroy()
      image.removeAttribute('src')
    }
  }, [name, url])
  if (failed) return <Status />
  return <div ref={host} role="img" aria-label={name} className={styles.picture} />
}

interface CapturableAudio extends HTMLAudioElement {
  captureStream?: () => MediaStream
}

// Tap a copy of the playing stream. Native controls and audio output remain independent.
function visualise(audio: CapturableAudio, canvas: HTMLCanvasElement) {
  const drawing = canvas.getContext('2d')
  if (!drawing || !audio.captureStream) return
  let stream: MediaStream | undefined
  let context: AudioContext | undefined
  let frame: number | undefined
  function stop() {
    if (frame !== undefined) cancelAnimationFrame(frame)
    stream?.getTracks().forEach(track => track.stop())
    if (context) void context.close()
    drawing?.clearRect(0, 0, canvas.width, canvas.height)
  }
  try {
    stream = audio.captureStream()
    if (!stream.getAudioTracks().length) {
      stop()
      return
    }
    context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 256
    context.createMediaStreamSource(stream).connect(analyser)
    const bins = new Uint8Array(analyser.frequencyBinCount)
    const step = canvas.width / bins.length
    const draw = () => {
      analyser.getByteFrequencyData(bins)
      drawing.clearRect(0, 0, canvas.width, canvas.height)
      drawing.fillStyle = getComputedStyle(canvas).color
      bins.forEach((level, i) => {
        const height = canvas.height * level / 255
        drawing.fillRect(i * step, canvas.height - height, step * 0.8, height)
      })
      frame = requestAnimationFrame(draw)
    }
    draw()
    return stop
  } catch {
    // A source may allow native playback but prohibit access to its samples.
    stop()
  }
}

function Media({ kind, url, name, autoPlay }: {
  kind: 'audio' | 'video'; url: string; name: string; autoPlay?: boolean
}) {
  const media = useRef<HTMLMediaElement | null>(null)
  const meter = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const element = media.current
    if (!element) return
    let stop: (() => void) | undefined
    function pause() {
      stop?.()
      stop = undefined
    }
    function play() {
      if (kind !== 'audio' || !meter.current || stop) return
      stop = visualise(element as HTMLAudioElement, meter.current)
    }
    element.addEventListener('playing', play)
    element.addEventListener('pause', pause)
    element.src = url
    return () => {
      element.removeEventListener('playing', play)
      element.removeEventListener('pause', pause)
      pause()
      element.pause()
      element.removeAttribute('src')
      element.load()
    }
  }, [kind, url, failed])
  if (failed) return <Status />
  const props = {
    ref: (element: HTMLMediaElement | null) => { media.current = element },
    controls: true,
    autoPlay,
    'aria-label': name,
    onError: () => setFailed(true),
  }
  if (kind === 'video') return <video {...props} className={styles.movie} playsInline />
  return <div className={styles.sound}>
    <canvas ref={meter} aria-hidden="true" width={512} height={80} />
    <audio {...props} />
  </div>
}

function Content({ kind, url, name, autoPlay }: { kind: Kind; url: string; name: string; autoPlay?: boolean }) {
  if (kind === 'text' || kind === 'pdf') return <ReadableFile kind={kind} name={name} url={url} />
  if (kind === 'image') return <Picture url={url} name={name} />
  return <Media kind={kind} url={url} name={name} autoPlay={autoPlay} />
}

export default function FilePreview({ file, url, autoPlay }: PreviewProps) {
  const kind = !file?.directory && previewKind(file?.mime)
  let content
  if (!file) content = <Status reason="empty" />
  else if (!kind || !url) content = <Status reason="unsupported" />
  else content = <Content key={kind + ':' + url} kind={kind} url={url} name={file.name} autoPlay={autoPlay} />
  return <div className={styles.preview}>{content}</div>
}
