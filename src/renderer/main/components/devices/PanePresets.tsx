// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { PaneLayout } from 'common/mergedPane'
import { groupNameLimit, memberKey, presetLimit, type GroupMember, type PanePreset } from 'common/mirrorGroup'
import { t } from 'common/util'
import Style from './DeviceGroups.module.scss'

export function paneName(layout: PaneLayout) {
  return t(layout === 'column' ? 'mergedPaneColumn' : layout === 'grid' ? 'mergedPaneGrid' : 'mergedPaneRow')
}

interface Controls {
  presets: PanePreset[]
  preset?: PanePreset
  disabled: boolean
  select(name: string): void
  edit(rename: boolean): void
  remove(): void
}

export const PresetControls = observer(function PresetControls({ presets, preset, disabled, select, edit, remove }: Controls) {
  return <div className={Style.presets}>
    {!!presets.length && <label>{t('panePreset')}
      <select data-action="preset-select" value={preset?.name ?? ''} disabled={disabled}
        onChange={e => select(e.currentTarget.value)}>
        <option value="">{t('panePresetOriginal')}</option>
        {presets.map(item => <option key={item.name} value={item.name}>{item.name} · {paneName(item.layout)}</option>)}
      </select>
    </label>}
    <div className={Style.tools}>
      <button type="button" data-action="preset-create" disabled={disabled || presets.length >= presetLimit}
        onClick={() => edit(false)}>{t('panePresetCreate')}</button>
      {preset && <>
        <button type="button" data-action="preset-rename" disabled={disabled}
          onClick={() => edit(true)}>{t('panePresetRename')}</button>
        <button type="button" data-action="preset-delete" disabled={disabled}
          onClick={remove}>{t('panePresetDelete')}</button>
      </>}
    </div>
  </div>
})

interface Editor {
  draft: PanePreset
  rename: boolean
  duplicate: boolean
  disabled: boolean
  members: GroupMember[]
  saving(value: boolean): void
  change(draft: PanePreset): void
}

export const PresetEditor = observer(function PresetEditor({ draft, rename, duplicate, disabled, members, saving, change }: Editor) {
  const [unavailable, setUnavailable] = useState(false)
  async function loadCurrent() {
    saving(true)
    try {
      const arrangement = await main.getMergedArrangement()
      const keys = arrangement?.deviceKeys
      const mapping = new Map(members.filter(m => m.sessionId).map(m => [memberKey(m.id), m.id]))
      if (!arrangement || !keys || keys.length !== draft.ids.length || new Set(keys).size !== keys.length ||
          !keys.every(key => mapping.has(key))) {
        setUnavailable(true)
        return
      }
      setUnavailable(false)
      change({ ...draft, layout: arrangement.layout, ids: keys.map(key => mapping.get(key)!) })
    } catch {
      setUnavailable(true)
    } finally {
      saving(false)
    }
  }
  return <>
    <label>{t('panePresetName')}<input type="text" value={draft.name} maxLength={groupNameLimit}
      disabled={disabled} onChange={e => change({ ...draft, name: e.currentTarget.value })} /></label>
    {duplicate && <p role="alert">{t('panePresetDuplicate')}</p>}
    {!rename && <>
      <label>{t('mergedPaneLayout')}
        <select data-action="preset-layout" value={draft.layout} disabled={disabled}
          onChange={e => change({ ...draft, layout: e.currentTarget.value as PaneLayout })}>
          {(['row', 'column', 'grid'] as const).map(item => <option key={item} value={item}>{paneName(item)}</option>)}
        </select>
      </label>
      <div className={Style.tools}>
        <button type="button" data-action="preset-current" disabled={disabled}
          onClick={() => void loadCurrent()}>{t('panePresetCurrent')}</button>
      </div>
      {unavailable && <p role="alert">{t('panePresetUnavailable')}</p>}
      <p>{t('panePresetHint')}</p>
    </>}
  </>
})
