// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useState } from 'react'
import { Dialog } from 'share/renderer/dialog/Dialog'
import type { IModalProps } from 'share/common/types'
import type { IBundleInfo } from 'common/types'
import { t } from 'common/util'
import { copyText } from 'share/renderer/lib/clipboard'
import dateFormat from '@scrcpy-plus/utilities/dateFormat'
import { notify } from 'share/renderer/lib/util'
import fallback from '../../../assets/default-icon.svg'
import ApplicationActions, { type BundleAction } from './ApplicationActions'
import LaunchMeasurement, { type LaunchTarget } from './LaunchMeasurement'
import Style from './BundleInfoModal.module.scss'

interface Details extends IModalProps {
  bundleInfo: IBundleInfo
  android?: boolean
  launchTarget?: LaunchTarget
  busy: boolean
  suspended?: boolean
  onAction: (action: BundleAction) => void
  favorite?: { active: boolean; disabled: boolean; toggle: () => void }
  returnFocus?: HTMLElement | null
  restoreFocus?: () => void
}

export default observer(function BundleInfoModal(props: Details) {
  const [measuring, setMeasuring] = useState(false)
  if (!props.visible) return null
  const info = props.bundleInfo
  const values: [string, string | number][] = [
    [t('bundleName'), info.bundleName], [t('version'), info.versionName],
    [t('sysBundle'), info.system ? t('yes') : t('no')], [t('apiTargetVersion'), info.apiTargetVersion],
  ]
  if (info.vendor) values.push([t('vendor'), info.vendor])
  values.push([t('installTime'), info.installTime ? dateFormat(new Date(info.installTime), 'yyyy-mm-dd HH:MM:ss') : ''])
  if (!props.android) values.push([t('releaseType'), info.releaseType])
  if (info.launchEntry) values.push([t(props.android ? 'androidMainActivity' : 'mainAbility'), info.launchEntry])

  async function copy(text: string, button: HTMLButtonElement) {
    if (await copyText(text, () => button.isConnected && !button.closest('[inert], [hidden]'))) {
      notify(t('copied'), { icon: 'info' })
    }
  }

  return <Dialog size="drawer" title={t('bundleInfo')} closeLabel={t('close')}
    suspended={props.suspended} onDismiss={props.onClose}
    restoreFocus={props.restoreFocus ?? (props.returnFocus ? () => props.returnFocus?.focus() : undefined)}
    footer={<ApplicationActions busy={props.busy || measuring} canOpen={!!info.launchEntry}
      canCleanCache={info.supportsCleanCache !== false} onAction={props.onAction} />}>
    <header className={Style.identity}>
      <img src={info.icon || fallback} alt="" onError={({ currentTarget }) => {
        if (currentTarget.getAttribute('src') !== fallback) currentTarget.src = fallback
      }} />
      <div><h3>{info.label}</h3>{info.versionName}</div>
      {props.favorite && <button type="button" className={Style.favorite}
        aria-pressed={props.favorite.active} disabled={props.busy || props.favorite.disabled}
        onClick={props.favorite.toggle}>{t(props.favorite.active ? 'appFavoriteRemove' : 'appFavoriteAdd')}</button>}
    </header>
    {props.launchTarget && info.launchEntry && <LaunchMeasurement target={props.launchTarget}
      name={info.bundleName} activity={info.launchEntry} busy={props.busy}
      measuring={measuring} setMeasuring={setMeasuring} />}
    <dl className={Style.fields}>
      {values.map(([name, value]) => {
        const text = String(value ?? '')
        return <div key={name}><dt>{name}</dt><dd>
          <button type="button" disabled={!text} title={t('workspaceCopyValue', { name, value: text })}
            onClick={event => void copy(text, event.currentTarget)}>
            {text || t('unknown')}
          </button>
        </dd></div>
      })}
    </dl>
  </Dialog>
})
