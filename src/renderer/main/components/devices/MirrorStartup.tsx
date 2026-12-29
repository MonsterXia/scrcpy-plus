// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { memberKey, readGroups, type MirrorGroup } from 'common/mirrorGroup'
import { startupStatus, type StartupRequest, type StartupState, type StartupStatus } from 'common/mirrorStartup'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import store from '../../store'
import { deviceLabels } from './deviceProfiles'
import Style from './DeviceGroups.module.scss'

function phaseName(phase: StartupState['phase']) {
  switch (phase) {
    case 'off': return t('startupOff')
    case 'invalid': return t('startupInvalid')
    case 'disabled': return t('startupDisabled')
    case 'next': return t('startupNext')
    case 'waiting': return t('startupWaiting')
    case 'changed': return t('startupChanged')
    case 'starting': return t('startupStarting')
    case 'attempted': return t('startupAttempted')
  }
}

function statusName(status: StartupStatus, platform: string) {
  switch (status) {
    case 'ready': return t(platform === 'iOS' ? 'plusIosInfoReadable' : 'plusReadyToMirror')
    case 'missing': return t('groupMissing')
    case 'ambiguous': return t('groupAmbiguous')
    case 'transient': return t('profileUnstable')
    case 'unauthorized': return platform === 'Android' ? t('startupAdb') :
      t(platform === 'iOS' ? 'plusIosTrustHint' : 'plusAuthorizationRequired')
    case 'unavailable': return t('plusDeviceUnavailable')
    case 'wdaUnavailable': return t('plusIosSetupRunner')
    case 'occupied': return t('startupOccupied')
    case 'starting': return t('plusSessionStarting')
    case 'started': return t('startupStarted')
    case 'failed': return t('plusStartFailed')
    case 'stopped': return t('startupStopped')
  }
}

const platformName = (id: string) => id.startsWith('android/') ? 'Android' : id.startsWith('ios/') ? 'iOS' : 'HarmonyOS'
type Save = Extract<StartupRequest, { action: 'save' }>

export default observer(function MirrorStartup({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  return <>
    <button type="button" data-action="mirror-startup" disabled={disabled} ref={opener}
      onClick={() => setOpen(true)}>{t('startupTitle')}</button>
    {open && <StartupDialog close={() => setOpen(false)} restore={() => opener.current?.focus()} />}
  </>
})

const StartupDialog = observer(function StartupDialog({ close, restore }: { close: () => void; restore: () => void }) {
  const [state, setState] = useState<StartupState>()
  const [groups, setGroups] = useState<MirrorGroup[]>([])
  const [draft, setDraft] = useState<Save>()
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [readFailed, setReadFailed] = useState(false)
  const [groupFailed, setGroupFailed] = useState(false)
  const [writeFailed, setWriteFailed] = useState(false)
  const [groupRevision, reloadGroups] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const write = useRef({ pending: false })
  const summary = useRef<HTMLDivElement>(null)
  const { targets, discoveryErrors, targetsError } = store
  const rule = state?.rule

  useEffect(() => {
    let active = true
    void main.getMainStore('mirrorGroups').then(raw => {
      if (active) { setGroups(readGroups(raw)); setGroupFailed(false) }
    }).catch(() => { if (active) { setGroups([]); setGroupFailed(true) } })
    return () => { active = false }
  }, [groupRevision])

  useEffect(() => {
    if (saving) return
    let active = true, timer: ReturnType<typeof setTimeout>
    const read = async () => {
      // Even a very fast write must invalidate earlier in-flight reads.
      const revision = write.current
      try {
        const result = await main.mirrorStartup({ action: 'read' })
        if (active && revision === write.current) { setState(result); setReadFailed(false) }
      } catch {
        if (active && revision === write.current) setReadFailed(true)
      }
      if (active) timer = setTimeout(() => void read(), 1500)
    }
    void read()
    return () => { active = false; clearTimeout(timer) }
  }, [targets, discoveryErrors, targetsError, saving])

  // The select uses opaque positions. Keep the actual choice by persistent
  // identity so a replacement at the same position cannot inherit consent.
  const labels = deviceLabels(targets)
  const devices = targets.flatMap(item => {
    const label = labels.get(item.key)
    return label?.id ? [{ id: label.id, name: label.detail }] : []
  })
  const group = draft && 'group' in draft ? draft.group : undefined
  const device = draft && 'device' in draft ? draft.device : undefined
  const index = group ? groups.indexOf(group) : devices.findIndex(item => item.id === device)
  const ids = group?.ids ?? (device ? [device] : [])
  const preview = ids.map(id => ({ id, status: startupStatus(id, targets, discoveryErrors) }))
  const canSave = !!state && !readFailed && !targetsError && !saving && !refreshing && index >= 0 &&
    preview.length > 0 && preview.every(member => member.status === 'ready')

  async function change(request: StartupRequest) {
    if (write.current.pending || !state || readFailed || (request.action === 'save' && !canSave)) return
    write.current = { pending: true }
    setSaving(true)
    setConfirming(false)
    setWriteFailed(false)
    try {
      setState(await main.mirrorStartup(request))
      setDraft(undefined)
      if ('group' in request) reloadGroups(value => value + 1)
      summary.current?.focus()
    } catch { setWriteFailed(true) }
    finally { write.current.pending = false; setSaving(false) }
  }

  async function refresh() {
    setRefreshing(true)
    if (groupFailed || (writeFailed && group)) {
      // A stale group must be reviewed again after reloading its membership.
      if (group) setDraft(undefined)
      reloadGroups(value => value + 1)
    }
    try { await store.refreshTargets() }
    finally { setRefreshing(false) }
  }

  const members = (items: StartupState['members'], saved: boolean) => <div className={Style.rows}>
    {items.map(({ id, status }, i) => {
      const platform = platformName(id)
      const label = labels.get(memberKey(id))
      const name = label?.id === id && status !== 'ambiguous' ? label.detail : undefined
      return <div key={id} className={Style.row} data-member-state={status}
        data-startup-member={saved ? status : undefined} data-startup-preview={saved ? undefined : status}>
        <span>{i + 1}. {name || platform}{name && <small>{platform}</small>}</span>
        <span>{statusName(status, platform)}</span>
      </div>
    })}
  </div>
  const storedGroup = rule?.groupId && groups.find(item => item.id === rule.groupId)
  const layout = group?.layout ?? 'independent'
  return <Dialog title={t('startupHeading')} onDismiss={saving ? undefined : close} restoreFocus={restore}
    closeLabel={t('close')} footer={<DialogFooter>
      <button type="button" data-tone="primary" data-startup-save="" disabled={!canSave}
        onClick={() => draft && void change(draft)}>{t(state && state.phase !== 'off' ? 'startupReplace' : 'startupSave')}</button>
      <button type="button" data-startup-close="" disabled={saving} onClick={close}>{t('close')}</button>
    </DialogFooter>}>
    <div className={Style.content}>
      {readFailed && <p role="alert">{t('startupReadFailed')}</p>}
      {groupFailed && <p role="alert">{t('groupReadFailed')}</p>}
      {writeFailed && <p role="alert">{t('startupWriteFailed')}</p>}
      {state ? <div role="status" ref={summary} tabIndex={-1} data-startup-phase={state.phase}>
        <strong>{phaseName(state.phase)}</strong>
        {rule && <p>{storedGroup && storedGroup.name}<small>{t(rule.layout === 'merged' ? 'plusLayoutMerged' : 'plusLayoutIndependent')}</small></p>}
        {members(state.members, true)}
        {state.layoutFailed && <p>{t('startupLayoutFailed')}</p>}
      </div> : !readFailed && <p role="status">{t('workspaceRefreshing')}</p>}
      <div className={Style.tools}>
        <button type="button" data-startup-refresh="" disabled={saving || refreshing}
          onClick={() => void refresh()}>{t(refreshing ? 'workspaceRefreshing' : 'refresh')}</button>
        {state && state.phase !== 'off' && <>
          {rule?.enabled && <button type="button" data-startup-disable="" disabled={saving || readFailed}
            onClick={() => void change({ action: 'disable' })}>{t('startupDisable')}</button>}
          <button type="button" data-startup-delete="" disabled={saving || readFailed}
            onClick={() => setConfirming(true)}>{t('startupDelete')}</button>
        </>}
      </div>
      <label>{t('startupTarget')}
        <select data-startup-target="" disabled={!state || saving || readFailed}
          value={index < 0 ? '' : (group ? 'g' : 'd') + index} onChange={event => {
            const value = event.currentTarget.value
            const i = Number(value.slice(1))
            setWriteFailed(false)
            setDraft(!value ? undefined : value.startsWith('g') ?
              { action: 'save', group: groups[i] } : { action: 'save', device: devices[i].id })
          }}>
          <option value="">{t('startupChoose')}</option>
          <optgroup label={t('startupSingle')}>
            {devices.map(({ id, name }, i) => <option key={id} value={'d' + i} data-startup-device="">{name} · {platformName(id)}</option>)}
          </optgroup>
          <optgroup label={t('groupTitle')}>
            {groups.map((item, i) => <option key={item.name} value={'g' + i} data-startup-group="">{item.name}</option>)}
          </optgroup>
        </select>
      </label>
      {draft && <div data-startup-layout={layout}>
        <strong>{t(layout === 'merged' ? 'plusLayoutMerged' : 'plusLayoutIndependent')}</strong>
        {members(preview, false)}
      </div>}
      {targetsError && <p role="alert">{t('targetRefreshFailed')}</p>}
      <p>{t('startupHint')}</p>
      {ids.some(id => id.startsWith('ios/')) && <p>{t('startupIos')}</p>}
      <p>{t('startupScope')}</p>
    </div>
    {confirming && <ConfirmDialog visible title={t('startupDelete')} confirmLabel={t('delete')}
      message={t('startupDeletePrompt')} onCancel={() => setConfirming(false)}
      onConfirm={() => void change({ action: 'delete' })} />}
  </Dialog>
})
