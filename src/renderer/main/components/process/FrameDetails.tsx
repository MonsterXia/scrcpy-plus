// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { slowThresholdMs, type FrameWindow } from './frameWindow'
import Style from './AndroidPerformance.module.scss'

function summary(frames: FrameWindow) {
  switch (frames.state) {
    case 'ok': return t('appFrameSummary', { total: frames.rows.length, slow: frames.slow })
    case 'denied': return t('appFrameDenied')
    case 'unlinked': return t('appFrameUnlinked')
    case 'unavailable': return t('appFrameUnavailable')
    case 'baseline': return t('appFrameBaseline')
    case 'idle': return t('appFrameIdle')
    case 'gap': return t('appFrameGap')
  }
}

export default observer(function FrameDetails({ frames, fps }: { frames: FrameWindow; fps?: number }) {
  return <section className={Style.frames} data-frame-state={frames.state} aria-label={t('appFrameOption')}>
    <strong>{summary(frames)}</strong>
    <p>{t('appFrameMethod', { ms: slowThresholdMs })}</p>
    <p>{fps === undefined ? t('appFrameNoDraws') : t('appFrameDraws', { fps: fps.toFixed(1) })}</p>
    {frames.state === 'ok' && <div>
      <table aria-label={t('appFrameOption')}>
        <thead><tr>
          <th>{t('appFrameStart')}</th><th>{t('appFrameEnd')}</th>
          <th>{t('appFrameDuration')}</th><th>{t('processSampleStatus')}</th>
        </tr></thead>
        <tbody>{[...frames.rows].sort((a, b) => Number(b.duration) - Number(a.duration))
          .map((row, index) => <tr key={index} data-slow={row.slow}>
            <td>{row.start}</td><td>{row.end}</td><td>{row.duration}</td>
            <td>{t(row.slow ? 'appFrameSlow' : 'appFrameNormal')}</td>
          </tr>)}</tbody>
      </table>
    </div>}
  </section>
})
