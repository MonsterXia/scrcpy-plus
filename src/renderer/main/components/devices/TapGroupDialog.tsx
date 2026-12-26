// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import type { MirrorSession } from 'common/types'
import type { TapPoint, TapRequest, TapReply, TapStatus } from 'common/automation/tapGroup'
import Style from './TapGroupDialog.module.scss'

function statusLabel(status: TapStatus) {
  return {
    missing: t('tapControlMissing'), ineligible: t('tapControlIneligible'),
    ambiguous: t('tapControlAmbiguous'), truncated: t('tapControlTruncated'),
    ready: t('tapGroupTarget'), expired: t('tapGroupExpired'), waiting: t('tapGroupWaiting'),
    geometry: t('tapGroupSize'), changed: t('tapGroupChanged'), taken: t('tapGroupTaken'),
    busy: t('tapGroupBusy'), disconnected: t('tapGroupDisconnected'), unavailable: t('tapGroupUnavailable'),
    sent: t('tapGroupSent'), unknown: t('tapGroupUnknown'), left: t('tapGroupLeft'), cancelled: t('tapGroupCancelled'),
  }[status]
}

type Picture = NonNullable<TapReply['image']>
function PickPoint({ image, enabled, point, preview, control }: {
  image: Picture; control: boolean; enabled: boolean; point?: TapPoint; preview: (point: TapPoint) => void
}) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([new Uint8Array(image.png)], { type: 'image/png' }))
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [image])
  const start = useRef<{ id: number; x: number; y: number; time: number } | undefined>(undefined)
  return <div className={Style.picture}>
    {url && <img alt={t('tapGroupLead')} src={url} draggable={false} data-enabled={enabled}
      onContextMenu={e => e.preventDefault()}
      onPointerDown={e => {
        start.current = undefined
        if (!enabled || !e.isPrimary || e.button !== 0 || e.buttons !== 1 || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp }
      }}
      onPointerMove={e => {
        const s = start.current
        if (s && (s.id !== e.pointerId || e.buttons !== 1 || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 4))
          start.current = undefined
      }}
      onLostPointerCapture={() => { start.current = undefined }}
      onPointerCancel={() => { start.current = undefined }}
      onPointerUp={e => {
        const s = start.current
        start.current = undefined
        if (!s || !enabled || e.pointerId !== s.id || e.button !== 0 || e.timeStamp - s.time > 400 ||
          Math.hypot(e.clientX - s.x, e.clientY - s.y) > 4) return
        const box = e.currentTarget.getBoundingClientRect()
        if (s.x < box.left || s.x >= box.right || s.y < box.top || s.y >= box.bottom) return
        preview({ x: Math.floor((s.x - box.left) / box.width * image.width),
          y: Math.floor((s.y - box.top) / box.height * image.height) })
      }} />}
    {point && <span data-control={control} aria-label={t('tapGroupPin')}
      style={{ left: point.x / image.width * 100 + '%', top: point.y / image.height * 100 + '%' }} />}
  </div>
}

interface Props { sessions: MirrorSession[]; initial: string; close(): void }

export const TapGroupDialog = observer(function TapGroupDialog({ sessions, initial, close }: Props) {
  const [options, setOptions] = useState<{ id: string; name: string; key: string }[]>([])
  const [primary, setPrimary] = useState(initial)
  const [snapshot] = useState(sessions)
  useEffect(() => {
    let live = true
    void main.syncTap({ command: 'choices' }).then(({ choices }) => {
      if (!live) return
      const current = (choices ?? []).flatMap(({ name, key }) => {
        const mirror = snapshot.find(s => s.deviceKey === key && s.state === 'running')
        return mirror ? [{ id: mirror.id, key, name }] : []
      })
      setOptions(current)
      setPrimary(current.find(s => s.key === initial)?.key ?? current[0]?.key ?? '')
    }).catch(() => { if (live) setError(true) })
    return () => { live = false }
  }, [snapshot, initial])
  const [followers, setFollowers] = useState<string[]>([])
  const [allowed, setAllowed] = useState(false)
  const [group] = useState(() => crypto.randomUUID())
  const [state, setState] = useState<TapReply>()
  const [image, setImage] = useState<Picture>()
  const [point, setPoint] = useState<TapPoint>()
  const [pending, setPending] = useState('')
  const [error, setError] = useState(false)
  const revision = useRef(0)
  const running = useRef(false)
  const sending = useRef(false)
  const members = options.length ? [primary, ...followers].map(key => options.find(s => s.key === key)!) : []
  const enabled = !!state || !!pending || error
  const ready = state?.rows.filter(r => r.status === 'ready').length ?? 0
  const busy = !!pending || !!state?.busy
  const control = state?.mode === 'control'

  const dismiss = () => {
    revision.current++
    if (running.current) {
      running.current = false
      void main.syncTap({ group, command: 'stop' }).catch(() => {})
    }
    close()
  }
  useEffect(() => () => {
    revision.current++
    if (running.current) void main.syncTap({ group, command: 'stop' }).catch(() => {})
  }, [group])

  async function send(request: TapRequest) {
    const ticket = ++revision.current
    running.current = true
    if (request.command !== 'status') setPending(request.command)
    if (request.command === 'refresh' && state) {
      setState({
        mode: request.mode ?? state.mode,
        rows: state.rows.map(row => row.disabled ? row : { key: row.key, status: 'waiting' }),
      })
    }
    if (['refresh', 'pause', 'start'].includes(request.command)) {
      setPoint(undefined)
      setImage(undefined)
    }
    try {
      const next = await main.syncTap(request)
      if (ticket !== revision.current) return
      if (next.stopped) { close(); return }
      if (next.image) setImage(next.image)
      setState(next)
    } catch {
      if (ticket === revision.current) {
        setError(true)
        void main.syncTap({ group, command: 'stop' }).catch(() => {})
      }
    } finally {
      if (ticket === revision.current) {
        sending.current = false
        setPending('')
      }
    }
  }
  useEffect(() => {
    if (error || !state || pending) return
    const timer = setTimeout(() => void send({ group, command: 'status' }), 600)
    return () => clearTimeout(timer)
  }, [state, pending, error])

  return <Dialog title={t('tapGroupTitle')} size={enabled ? 'wide' : 'normal'}
    closeLabel={t('close')} onDismiss={dismiss}
    footer={<DialogFooter>
      {enabled ? <>
        {!error && <button type="button" data-tap="pause" disabled={!!state?.paused}
          onClick={() => void send({ group, command: 'pause' })}>{t('tapGroupPause')}</button>}
        <button type="button" data-tap="stop" data-tone="danger" onClick={dismiss}>{t('tapGroupStop')}</button>
      </> : <>
        <button type="button" data-tap="start" data-tone="primary" disabled={!allowed || !followers.length || !members[0]}
          onClick={() => void send({ command: 'start', group, members: members.map(({ key, id }) => ({ key, id })) })}>
          {t('tapGroupStart')}
        </button>
        <button type="button" onClick={close}>{t('cancel')}</button>
      </>}
    </DialogFooter>}>
    {!enabled ? <div className={Style.setup}>
      <p>{t('tapGroupSetup')}</p>
      <label>{t('tapGroupLead')}
        <select data-tap="primary" value={primary} onChange={e => {
          setPrimary(e.target.value)
          setFollowers([])
          setAllowed(false)
        }}>{options.map(s => <option key={s.id} value={s.key}>{s.name}</option>)}</select>
      </label>
      <strong>{t('tapGroupFollow')}</strong>
      {options.filter(s => s.key !== primary).map(s => <label key={s.id}>
        <input type="checkbox" data-follow={s.key} checked={followers.includes(s.key)}
          disabled={!followers.includes(s.key) && followers.length >= 7} onChange={e => {
            setFollowers(e.target.checked ? [...followers, s.key] : followers.filter(k => k !== s.key))
            setAllowed(false)
          }} />{s.name}
      </label>)}
      <label><input type="checkbox" data-tap="consent" checked={allowed}
        onChange={e => setAllowed(e.target.checked)} />{t('tapGroupConsent')}</label>
    </div> : <div className={Style.active}>
      <p role="status">{error ? t('tapGroupError') : state?.paused ? t('tapGroupPaused') :
        busy ? t(pending === 'confirm' ? 'tapGroupDispatch' : 'tapGroupWorking') :
        state?.observation ? t(control ? 'tapControlPick' : 'tapGroupPick') :
        state?.token ? t(control ? 'tapControlCheck' : 'tapGroupCheck') : t('tapGroupDone')}</p>
      <div className={Style.preview}>
        {image && !error && <PickPoint image={image} control={control} enabled={!busy && !!state?.observation}
          point={control ? state?.marker : point} preview={p => {
            if (sending.current || !state?.observation) return
            sending.current = true
            setPoint(p)
            void send({ command: 'preview', group, observation: state.observation, point: p })
          }} />}
      </div>
      <div className={Style.results}>
        {!error && <div className={Style.modes}>
          {(['display', 'control'] as const).map(mode => <label key={mode}>
            <input name="tap-mode" type="radio" data-tap={mode} checked={(state?.mode ?? 'display') === mode}
              disabled={busy || !!state?.paused || !!state?.rows[0]?.disabled}
              onChange={() => void send({ group, command: 'refresh', mode })} />
            {t(mode === 'display' ? 'tapModeDisplay' : 'tapModeControl')}
          </label>)}
        </div>}
        {members.map((member, i) => {
          const row = state?.rows[i]
          return <div key={member.id} data-tap-status={row?.status} className={Style.row}>
            <div><small>{t(i ? 'tapGroupFollow' : 'tapGroupLead')}</small><strong>{member.name}</strong>
              {row?.candidate && <bdi>{row.candidate.label} · {row.candidate.role}</bdi>}
              {row && <span>{statusLabel(row.status)}{row.point && ' · ' + row.point.x + ', ' + row.point.y}</span>}
            </div>
            {!!i && !row?.disabled && !error && <button type="button" data-leave={member.key}
              disabled={pending === 'start' || pending === 'refresh'} onClick={() => void send({ group, command: 'leave', key: member.key })}>{t('tapGroupLeave')}</button>}
          </div>
        })}
        {!error && <div className={Style.actions}>
          {state?.token && <button type="button" data-tone="primary" data-tap="confirm" disabled={busy || ready < 2}
            onClick={() => {
              if (sending.current) return
              sending.current = true
              void send({ group, command: 'confirm', token: state.token! })
            }}>{t('tapGroupConfirm', { count: ready })}</button>}
          <button type="button" data-tap="refresh" disabled={busy || state?.rows[0]?.disabled}
            onClick={() => void send({ group, command: 'refresh' })}>
            {t(state?.paused ? 'tapGroupResume' : 'tapGroupRefresh')}
          </button>
        </div>}
      </div>
    </div>}
  </Dialog>
})
