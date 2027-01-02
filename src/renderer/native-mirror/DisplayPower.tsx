import { observer } from 'mobx-react-lite'
import { useState } from 'react'
import type { AndroidDisplayPowerState, MirrorDisplay } from 'common/types'
import { t } from 'common/util'
import Style from '../screencast/components/Toolbar.module.scss'

function hint(state?: AndroidDisplayPowerState) {
  switch (state) {
    case 'off-accepted': return t('androidDisplayOffAccepted')
    case 'on-accepted': return t('androidDisplayOnAccepted')
    case 'unconfirmed': return t('androidDisplayUnconfirmed')
    case 'unsupported': return t('androidDisplayUnsupported')
    default: return t('androidDisplayHint')
  }
}

export default observer(function DisplayPower({ active, display, state, busy, setBusy }: {
  active: boolean
  display: () => MirrorDisplay | undefined
  state?: AndroidDisplayPowerState
  busy: boolean
  setBusy: (value: boolean) => void
}) {
  const [failed, setFailed] = useState(false)
  const restore = state === 'off-accepted' || state === 'unconfirmed'
  const action = restore ? 'on' : 'off'
  const blocked = busy || state === 'unsupported'
  async function change() {
    const epoch = display()?.geometryEpoch
    if (!epoch) { setFailed(true); return }
    setFailed(false)
    setBusy(true)
    const sent = await main.androidDisplayPower(action, epoch).catch(() => false)
    setFailed(!sent)
    setBusy(false)
  }
  return <>
    <button type="button" className={Style.resetQuality} data-display-power={action}
      disabled={!active} aria-disabled={blocked} aria-describedby="display-power-hint"
      onClick={event => { if (event.isTrusted && !blocked) void change() }}>
      {t(restore ? 'androidDisplayOn' : 'androidDisplayOff')}
    </button>
    <span className={Style.modeHint} id="display-power-hint" role={failed || state === 'unconfirmed' ? 'alert' : 'status'}>
      {busy ? t('androidDisplayPending') : failed ? t('androidDisplayUnavailable') : hint(state)} {t('androidDisplayRecovery')}
    </span>
  </>
})
