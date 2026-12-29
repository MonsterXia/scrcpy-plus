// SPDX-License-Identifier: MIT
import { useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import { t } from 'common/util'
import type { MirrorSession } from 'common/types'
import {
  groupLimit, groupNameLimit, matchMember, readGroups, replacePanePresets, type MirrorGroup, type PanePreset,
  type RestoreResult, type SavedLayout,
} from 'common/mirrorGroup'
import store from '../../store'
import { deviceLabels } from './deviceProfiles'
import { PresetControls, PresetEditor, paneName } from './PanePresets'
import Style from './DeviceGroups.module.scss'

interface Props {
  sessions: MirrorSession[]
  selection: string[]
  busy: boolean
  run: (name: string, failure: string, action: () => Promise<void>) => Promise<void>
}

const platformName = (platform: string) => platform === 'android' ? 'Android' : platform === 'ios' ? 'iOS' : 'HarmonyOS'
const layoutName = (layout: SavedLayout) => layout === 'merged' ? t('plusLayoutMerged') : t('plusLayoutIndependent')
function statusName(status: ReturnType<typeof matchMember>['status'], platform: string) {
  switch (status) {
    case 'ready': return t(platform === 'iOS' ? 'plusIosInfoReadable' : 'plusReadyToMirror')
    case 'running': return t('groupRunning')
    case 'starting': return t('plusSessionStarting')
    case 'missing': return t('groupMissing')
    case 'unauthorized': return t(platform === 'iOS' ? 'plusIosTrustHint' : 'plusAuthorizationRequired')
    case 'unavailable': return t('plusDeviceUnavailable')
    case 'occupied': return t('groupOccupied')
    case 'ambiguous': return t('groupAmbiguous')
  }
}

export default observer(function DeviceGroups({ sessions, selection, busy, run }: Props) {
  const opener = useRef<HTMLButtonElement>(null)
  const [mode, setMode] = useState<'new' | 'rename' | 'view' | 'preset-create' | 'preset-rename'>()
  const [groups, setGroups] = useState<MirrorGroup[]>([])
  const [index, setIndex] = useState(0)
  const [draft, setDraft] = useState<MirrorGroup>({ name: '', ids: [], layout: 'independent' })
  const [confirming, setConfirming] = useState(false)
  const [presetName, setPresetName] = useState('')
  const [paneDraft, setPaneDraft] = useState<PanePreset>()
  const [removePreset, setRemovePreset] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<RestoreResult>()
  const [verified, setVerified] = useState(false)
  const group = groups[index]
  const labels = deviceLabels(store.targets)
  const choices = store.targets.flatMap(device => {
    const item = labels.get(device.key)
    return item?.id ? [item] : []
  })
  const presets = group?.presets ?? []
  const preset = presets.find(item => item.name === presetName)
  const editing = mode === 'preset-create' || mode === 'preset-rename'
  const ids = (editing ? paneDraft : preset)?.ids ?? group?.ids ?? []
  const members = ids.map(id => matchMember(id, store.targets, sessions))
  const eligible = members.flatMap(item => item.member ? [item.member] : [])
  const preview = mode === 'view'
  const disabled = busy || saving
  const name = draft.name.trim()
  const duplicate = groups.some((item, i) => item.name === name && (mode !== 'rename' || i !== index))
  // A device can disappear during the opening refresh or while editing.
  // Keep absent members only when renaming an existing group.
  const visibleIds = draft.ids.filter(id => choices.some(item => item.id === id))
  const paneTitle = paneDraft?.name.trim()
  const duplicatePreset = presets.some(item => item.name === paneTitle && (mode !== 'preset-rename' || item !== preset))
  const canSave = editing ? paneTitle && !duplicatePreset :
    name && !duplicate && (mode === 'rename' || (visibleIds.length > 0 && visibleIds.length <= groupLimit))

  function choose(next: number, available = groups) {
    setIndex(next)
    setPresetName('')
    setPaneDraft(undefined)
    setError('')
    setResult(undefined)
    setMode(available.length ? 'view' : 'new')
    if (!available.length) create()
  }

  function previewPreset(value: string) {
    setError('')
    setResult(undefined)
    setPresetName(value)
    setMode('view')
    setPaneDraft(undefined)
  }

  async function savePreset(remove = false) {
    if (disabled) return
    const next = presets.slice()
    if (remove) {
      if (!preset) return
      next.splice(next.indexOf(preset), 1)
    } else {
      if (!canSave || !paneDraft || !paneTitle) return
      const value = { ...paneDraft, name: paneTitle }
      if (mode === 'preset-rename' && preset) next[next.indexOf(preset)] = value
      else next.push(value)
    }
    setRemovePreset(false)
    setSaving(true)
    try {
      const raw = await main.getMainStore('mirrorGroups')
      const updated = replacePanePresets(raw, group, next)
      await main.setMainStore('mirrorGroups', updated)
      const loaded = readGroups(updated)
      setGroups(loaded)
      setIndex(loaded.findIndex(item => item.name === group.name))
      previewPreset(remove ? '' : paneTitle ?? '')
    } catch {
      setError(t('groupSaveFailed'))
    } finally {
      setSaving(false)
    }
  }

  function create() {
    setError('')
    const ids = choices.flatMap(({ device, id }) => id && selection.includes(device.key) ? [id] : [])
    setDraft({ name: '', ids: ids.slice(0, groupLimit), layout: 'independent' })
    setMode('new')
  }

  function refresh(open = false) {
    void run('group-refresh', 'targetRefreshFailed', async () => {
      setVerified(false)
      setError('')
      setResult(undefined)
      try {
        const loaded = open ? readGroups(await main.getMainStore('mirrorGroups')) : groups
        if (open) setGroups(loaded)
        const fresh = await store.refreshTargets()
        if (open) choose(0, loaded)
        if (fresh) {
          await main.getMirrorSessions()
          setVerified(true)
        } else setError(t('targetRefreshFailed'))
      } catch {
        if (open) { setGroups([]); setMode('view') }
        setError(t('groupReadFailed'))
      }
    })
  }

  async function save(remove = false) {
    if (disabled || (!remove && !canSave)) return
    setConfirming(false)
    setSaving(true)
    const next = [...groups]
    if (remove) next.splice(index, 1)
    else if (mode === 'rename') next[index] = { ...group, name }
    else next.push({ name, ids: visibleIds, layout: draft.layout })
    try {
      await main.setMainStore('mirrorGroups', next)
      setGroups(next)
      choose(mode === 'new' ? next.length - 1 : Math.max(0, Math.min(index, next.length - 1)), next)
    } catch {
      setError(t('groupSaveFailed'))
    } finally {
      setSaving(false)
    }
  }

  function restore() {
    if (disabled || !verified || !eligible.length) return
    void run('group-restore', 'plusStartFailed', async () => {
      setResult(undefined)
      setError('')
      setVerified(false)
      try {
        if (!await store.refreshTargets()) throw Error()
        // Only send the entries approved on the preview, even if more devices arrived.
        const response = await main.restoreMirrorGroup(preset
          ? { layout: 'merged', members: eligible, paneLayout: preset.layout }
          : { layout: group.layout, members: eligible })
        setResult(response)
        setVerified(true)
      } catch {
        setError(t('groupRestoreFailed'))
      }
    })
  }

  const close = () => { if (!disabled) setMode(undefined) }
  const cancel = () => editing ? previewPreset(presetName) : preview || !groups.length ? close() : choose(index)
  const title = editing ? t(mode === 'preset-create' ? 'panePresetCreate' : 'panePresetRename')
    : preview ? t('groupTitle') : mode === 'new' ? t('groupCreate') : t('groupRename')
  const list = <div className={Style.rows}>
    {members.map(({ key, id, status }, i) => {
      const platform = platformName(id.split('/')[0])
      const label = status === 'ambiguous' ? undefined : labels.get(key)?.detail
      return <div className={Style.row} key={id} data-member-state={status}>
        <span>{i + 1}. {label || platform}
          {label && <small>{platform}</small>}
          {!eligible.some(member => member.id === id) && status !== 'occupied' &&
            sessions.some(session => session.deviceKey === key) && <small>{t('groupOccupied')}</small>}
        </span>
        <span>{statusName(status, platform)}</span>
        {mode === 'preset-create' && paneDraft && <div className={Style.tools}>
          {([-1, 1] as const).map(delta => {
            const to = i + delta
            const blocked = disabled || to < 0 || to >= ids.length
            return <button type="button" key={delta} data-action={delta < 0 ? 'preset-up' : 'preset-down'}
              aria-label={t(delta < 0 ? 'panePresetUp' : 'panePresetDown', { number: i + 1 })}
              aria-disabled={blocked} onClick={event => {
                if (blocked) return
                const button = event.currentTarget
                const next = ids.slice()
                next.splice(to, 0, ...next.splice(i, 1))
                setPaneDraft({ ...paneDraft, ids: next })
                requestAnimationFrame(() => {
                  button.focus({ preventScroll: true })
                  button.closest('[data-member-state]')?.scrollIntoView({ block: 'nearest' })
                })
              }}>{delta < 0 ? '↑' : '↓'}</button>
          })}
        </div>}
      </div>
    })}
  </div>
  return <>
    <button type="button" ref={opener} data-action="groups" disabled={disabled}
      onClick={() => refresh(true)}>{t('groupTitle')}</button>
    {mode && <Dialog title={title} closeLabel={t('close')} onDismiss={disabled ? undefined : editing ? cancel : close}
      restoreFocus={() => opener.current?.focus()} footer={<DialogFooter>
        {preview ? <button type="button" data-tone="primary" data-action="group-restore" onClick={restore}
          disabled={disabled || !verified || !eligible.length}>{t('groupRestore')}</button> :
          <button type="button" data-tone="primary" data-action="group-save" onClick={() => editing ? void savePreset() : void save()}
            disabled={disabled || !canSave}>{t('save')}</button>}
        <button type="button" disabled={disabled} onClick={cancel}>{t(preview ? 'close' : 'cancel')}</button>
      </DialogFooter>}>
      <div className={Style.content}>
        {error && <p role="alert">{error}</p>}
        {preview && !group && <button type="button" disabled={disabled} onClick={() => refresh(true)}>{t('refresh')}</button>}
        {preview && group && <>
          <select aria-label={t('groupTitle')} value={index} disabled={disabled} onChange={e => choose(Number(e.target.value))}>
            {groups.map((item, i) => <option key={item.name} value={i}>{item.name}</option>)}
          </select>
          <div className={Style.tools}>
            <button type="button" data-action="group-create" disabled={disabled} onClick={create}>{t('groupCreate')}</button>
            <button type="button" data-action="group-rename" disabled={disabled} onClick={() => {
              setError(''); setDraft(group); setMode('rename')
            }}>{t('groupRename')}</button>
            <button type="button" data-action="group-delete" disabled={disabled} onClick={() => setConfirming(true)}>{t('groupDelete')}</button>
            <button type="button" data-action="group-refresh" disabled={disabled} onClick={() => refresh()}>{t('refresh')}</button>
          </div>
          <PresetControls presets={presets} preset={preset} disabled={disabled} select={previewPreset}
            remove={() => setRemovePreset(true)} edit={rename => {
              setError('')
              setPaneDraft({ name: rename && preset ? preset.name : '', ids, layout: preset?.layout ?? 'row' })
              setMode(rename ? 'preset-rename' : 'preset-create')
            }} />
          <strong>{preset ? layoutName('merged') + ' · ' + paneName(preset.layout) : layoutName(group.layout)}</strong>
          {list}
          {members.some(item => item.status === 'ready' && item.id.startsWith('ios/')) &&
            <p>{t('groupIosPrepare')}</p>}
          <p>{t(preset || group.layout === 'merged' ? 'groupMergeScope' : 'groupSeparateScope')}</p>
          {result && <div role="status">
            <p>{t('groupResult')}</p>
            {!!result.failed.length && <p>{t('groupFailures', {
              numbers: result.failed.map(id => ids.indexOf(id) + 1).join(', '),
            })}</p>}
            {result.layoutFailed && <p>{t('plusLayoutFailed')}</p>}
          </div>}
        </>}
        {editing && paneDraft && <>
          <PresetEditor draft={paneDraft} change={setPaneDraft} rename={mode === 'preset-rename'}
            duplicate={duplicatePreset} members={eligible} disabled={disabled} saving={setSaving} />
          {list}
        </>}
        {!preview && !editing && <>
          <label>{t('groupName')}<input type="text" value={draft.name} maxLength={groupNameLimit}
            disabled={disabled} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
          {duplicate && <p role="alert">{t('groupDuplicate')}</p>}
          {mode === 'new' && <>
            <label>{t('plusLayoutMode')}<select disabled={disabled} value={draft.layout}
              onChange={e => setDraft({ ...draft, layout: e.target.value as SavedLayout })}>
              <option value="independent">{layoutName('independent')}</option>
              <option value="merged">{layoutName('merged')}</option>
            </select></label>
            <p>{t('groupChoose')}</p>
            <div className={Style.rows}>
              {choices.map(({ id, detail, device }) => {
                if (!id) return null
                const checked = visibleIds.includes(id)
                return <label className={Style.row} key={id}>
                  <input type="checkbox" disabled={disabled || (!checked && visibleIds.length >= groupLimit)}
                    checked={checked} onChange={() => setDraft({ ...draft, ids: checked ?
                      visibleIds.filter(value => value !== id) : [...visibleIds, id] })} />
                  <span>{detail}<small>{platformName(device.platform)}</small></span>
                </label>
              })}
            </div>
          </>}
        </>}
      </div>
      {confirming && <ConfirmDialog visible title={t('groupDelete')} confirmLabel={t('groupDelete')}
        message={t('groupDeletePrompt', { name: group.name })} onCancel={() => setConfirming(false)}
        onConfirm={() => void save(true)} />}
      {removePreset && preset && <ConfirmDialog visible title={t('panePresetDelete')} confirmLabel={t('panePresetDelete')}
        message={t('panePresetDeletePrompt', { name: preset.name })} onCancel={() => setRemovePreset(false)}
        onConfirm={() => void savePreset(true)} />}
    </Dialog>}
  </>
})
