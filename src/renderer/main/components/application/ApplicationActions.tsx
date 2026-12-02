// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './BundleInfoModal.module.scss'

export type BundleAction = 'open' | 'stop' | 'cleanCache' | 'cleanData' | 'uninstall'

export function actionLabels() {
  return {
    open: t('open'), stop: t('stop'), cleanCache: t('cleanCache'),
    cleanData: t('cleanData'), uninstall: t('uninstall'),
  }
}

interface Actions {
  busy: boolean
  canOpen: boolean
  canCleanCache: boolean
  onAction: (action: BundleAction) => void
}
export default observer(function ApplicationActions(props: Actions) {
  const labels = actionLabels()
  function action(key: BundleAction, tone?: 'danger' | 'primary') {
    return <button type="button" disabled={props.busy || (key === 'open' && !props.canOpen)}
      data-tone={tone} onClick={() => props.onAction(key)}>{labels[key]}</button>
  }
  const maintenance = <details className={Style.maintenance}>
    <summary>{t('applicationMaintenance')}</summary>
    {props.canCleanCache && action('cleanCache')}
    {action('cleanData')}
    {action('uninstall', 'danger')}
  </details>
  return <DialogFooter secondary={maintenance}>
    {action('open', 'primary')}
    {action('stop', 'danger')}
  </DialogFooter>
})
