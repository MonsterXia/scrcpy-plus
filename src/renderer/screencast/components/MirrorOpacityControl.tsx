// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { minimumMirrorOpacity, type MirrorOpacity } from 'common/mirrorOpacity'
import Style from './Toolbar.module.scss'

export default observer(function MirrorOpacityControl() {
  const [state, setState] = useState<MirrorOpacity>()
  useEffect(() => {
    const read = () => { void main.mirrorOpacity().catch(console.error) }
    const off = main.on('mirrorOpacityChanged', setState)
    const moved = main.on('mergedMirrorLabel', read)
    read()
    return () => { off(); moved() }
  }, [])
  if (!state) return null
  if (state.percent === null) {
    return <p role="status" className={Style.modeHint}>{t('mirrorOpacityUnsupported')}</p>
  }
  const apply = (percent: number) => {
    void main.mirrorOpacity({ windowId: state.windowId, percent }).catch(console.error)
  }
  return <div className={Style.opacity}>
    <label>{t('mirrorWindowOpacity')}
      <input data-mirror-opacity="" aria-label={t('mirrorWindowOpacity')} type="range" min={minimumMirrorOpacity} max={100} step={5}
        value={state.percent} aria-valuetext={state.percent + '%'}
        onChange={event => apply(event.currentTarget.valueAsNumber)} />
    </label>
    <span>{state.percent}%</span>
    <button data-reset-opacity="" type="button" className={Style.retryVideo} onClick={() => apply(100)}>
      {t('mirrorOpacityReset')}
    </button>
  </div>
})
