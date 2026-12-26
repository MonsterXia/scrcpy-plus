import { observer } from 'mobx-react-lite'
import { useEffect, useState, type RefObject } from 'react'
import { androidPresets, type AndroidPreset, type AndroidQuality } from 'common/androidQuality'
import { t } from 'common/util'
import { MirrorToolsSelect } from '../screencast/components/MirrorToolsPanel'
import Style from '../screencast/components/Toolbar.module.scss'

export interface PaintCounter { width: number; height: number; count: number }

export function presetLabel(preset: AndroidPreset) {
  return t(preset === 'default' ? 'androidQualityDefault' : preset === 'smooth' ? 'androidQualitySmooth' : 'androidQualityDetail')
}

export default observer(function Quality({ quality, paints, connected, expanded }: {
  quality: AndroidQuality
  paints: RefObject<PaintCounter>
  connected: boolean
  expanded: boolean
}) {
  const [selected, setSelected] = useState(quality.requested)
  const [actual, setActual] = useState<{ width: number; height: number; fps: string }>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setSelected(quality.requested)
    setFailed(false)
  }, [quality.requested, connected])
  useEffect(() => {
    setActual(undefined)
    if (!expanded || !connected) return
    let start = window.performance.now()
    let previous = paints.current.count
    const timer = window.setInterval(() => {
      const now = window.performance.now()
      const { width, height, count } = paints.current
      if (width && height && now > start) {
        setActual({ width, height, fps: ((count - previous) * 1000 / (now - start)).toFixed(1) })
      }
      previous = count
      start = now
    }, 1000)
    return () => window.clearInterval(timer)
  }, [paints, expanded, connected])
  const { maxSize, maxFps, videoBitRate } = androidPresets[selected]
  return <>
    <MirrorToolsSelect label={t('androidQuality')} value={selected} disabled={!connected || busy}
      onChange={event => { setSelected(event.currentTarget.value as AndroidPreset); setFailed(false) }}>
      {(Object.keys(androidPresets) as AndroidPreset[]).map(key =>
        <option key={key} value={key}>{presetLabel(key)}</option>)}
    </MirrorToolsSelect>
    {connected && selected !== quality.requested && <button type="button" className={Style.retryVideo}
      disabled={busy} onClick={() => {
        setBusy(true)
        void main.androidQuality(selected).catch(() => setFailed(true)).finally(() => setBusy(false))
      }}>{t('androidQualityApply')}</button>}
    <p className={Style.modeHint}>{t('androidQualityRequest', { maxSize, maxFps, mbps: videoBitRate / 1e6 })}</p>
    {connected && actual && <p className={Style.modeHint}>{t('androidQualityPaint', actual)}</p>}
    {connected && selected !== quality.requested && <p className={Style.modeHint}>{t('androidQualityRestart')}</p>}
    {connected && failed && <p className={Style.modeHint} role="alert">{t('androidQualityBusy')}</p>}
  </>
})
