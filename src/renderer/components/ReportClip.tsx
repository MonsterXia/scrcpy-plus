// SPDX-License-Identifier: MIT
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { frameEnd, trimRewind, type RewindClip } from '../lib/rewindBuffer'
import Style from './ProblemReport.module.scss'

export interface ClipSelection { first: number; last: number; attached: boolean }
export const seconds = (ms: number) => (ms / 1000).toFixed(3)

export default observer(function ReportClip({ clip, selection, change, discard }: {
  clip: RewindClip
  selection: ClipSelection
  change: (value: ClipSelection) => void
  discard: () => void
}) {
  const { first, last, attached } = selection
  const video = useRef<HTMLVideoElement>(null)
  const [playback, setPlayback] = useState<'loading' | 'ready' | 'error'>('loading')
  // A data URL keeps the preview local, with no temporary file or persistent
  // object URL. The saved attachment uses the same inclusive frame indices.
  const preview = useMemo(() => {
    const { webm, duration } = trimRewind(clip, first, last)
    return { url: 'data:video/webm;base64,' + webm.toBase64(), duration }
  }, [clip, first, last])
  useLayoutEffect(() => {
    const player = video.current!
    player.src = preview.url
    return () => {
      player.pause()
      player.removeAttribute('src')
      player.load()
    }
  }, [preview])
  function trim(first: number, last: number) {
    setPlayback('loading')
    change({ first, last, attached: false })
  }

  return <section className={Style.clip}>
    <h3>{t('rewindCoverage', { duration: seconds(clip.duration) })}</h3>
    <video key={first + '-' + last} ref={video} aria-label={t('rewindPreview')} tabIndex={0}
      controls controlsList="nodownload" disablePictureInPicture muted playsInline
      onLoadedData={() => setPlayback('ready')} onError={() => {
        setPlayback('error')
        change({ first, last, attached: false })
      }} />
    {playback === 'error' && <p role="alert">{t('rewindUnavailable')}</p>}
    <label>{t('rewindFirst')} <select value={first} onChange={e => trim(Number(e.target.value), last)}>
      {clip.frames.map((frame, i) => i <= last &&
        <option key={i} value={i}>{seconds(frame.ms)}</option>)}
    </select></label>
    <label>{t('rewindLast')} <select value={last} onChange={e => trim(first, Number(e.target.value))}>
      {clip.frames.map((_, i) => i >= first &&
        <option key={i} value={i}>{seconds(frameEnd(clip, i))}</option>)}
    </select></label>
    <label><input type="checkbox" checked={attached} disabled={playback !== 'ready'}
      onChange={e => change({ first, last, attached: e.currentTarget.checked })} />
      {t('rewindAttach', { duration: seconds(preview.duration) })}</label>
    <button type="button" onClick={discard}>{t('rewindDiscard')}</button>
  </section>
})
