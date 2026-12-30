// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import {
  notificationApps,
  notificationDevice,
  type NotificationStart,
  type NotificationView,
} from 'common/phoneNotifications'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import store from '../../store'
import Style from './PhoneNotifications.module.scss'

type State = NotificationView['state'] | 'paused' | 'off'
function describe(state: State) {
  switch (state) {
    case 'connecting':
      return t('phoneInboxConnecting')
    case 'waiting':
      return t('phoneInboxWaiting')
    case 'active':
      return t('phoneInboxActive')
    case 'denied':
      return t('phoneInboxDenied')
    case 'permission':
      return t('phoneInboxPermission')
    case 'unavailable':
      return t('phoneInboxUnavailable')
    case 'disconnected':
      return t('phoneInboxDisconnected')
    case 'timeout':
      return t('phoneInboxTimeout')
    case 'invalid':
      return t('phoneInboxInvalid')
    case 'paused':
      return t('phoneInboxPaused')
    case 'off':
      return t('phoneInboxOff')
  }
}

function sound(context: AudioContext) {
  if (context.state !== 'running') return
  const tone = context.createOscillator()
  const gain = context.createGain()
  gain.gain.setValueAtTime(0.04, context.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.09)
  tone.frequency.value = 720
  tone.connect(gain).connect(context.destination)
  tone.start()
  tone.stop(context.currentTime + 0.1)
}

function release(session: string) {
  void main.phoneNotifications({ command: 'stop', session }).catch(() => {})
}

const Inbox = observer(function Inbox({ deviceKey, attachment }: { deviceKey: string; attachment: number }) {
  const [packages, setPackages] = useState('')
  const [pairing, setPairing] = useState('')
  const [body, setBody] = useState(false)
  const [muted, setMuted] = useState(true)
  const [confirm, setConfirm] = useState<NotificationStart>()
  const [view, setView] = useState<NotificationView | { state: 'paused' | 'off' }>({ state: 'off' })
  const [sending, setSending] = useState(false)
  const run = useRef(0)
  const session = useRef('')
  const audio = useRef<AudioContext | undefined>(undefined)
  const revision = useRef(0)
  const apps = packages.split(',').map((name) => name.trim())
  const valid = notificationApps(apps)
  const live = 'session' in view || sending

  function clear() {
    run.current++
    if (session.current) release(session.current)
    session.current = ''
    revision.current = 0
    void audio.current?.close()
    audio.current = undefined
  }
  useEffect(() => clear, [])

  function stop(reason: 'paused' | 'off' | 'unavailable') {
    clear()
    setView({ state: reason })
    setConfirm(undefined)
    setSending(false)
    setMuted(true)
    setBody(false)
    setPairing('')
    if (reason === 'off') setPackages('')
  }

  async function start() {
    if (!confirm) return
    setConfirm(undefined)
    setPairing('')
    setSending(true)
    const token = ++run.current
    let request: Parameters<typeof main.phoneNotifications>[0] = confirm
    try {
      while (token === run.current) {
        const next: NotificationView = await main.phoneNotifications(request)
        if (token !== run.current) {
          if ('session' in next && request.command === 'start') release(next.session)
          return
        }
        if (!('session' in next)) {
          stop('unavailable')
          setView(next)
          return
        }
        session.current = next.session
        setSending(false)
        setView(next)
        if (next.state === 'active' && next.items.length && next.items[0].revision > revision.current) {
          revision.current = next.items[0].revision
          if (audio.current) sound(audio.current)
        }
        request = { command: 'read', session: next.session }
        await new Promise((resolve) => window.setTimeout(resolve, 250))
      }
    } catch {
      if (token === run.current) stop('unavailable')
    }
  }

  function toggleMute() {
    if (muted) {
      try {
        audio.current = new AudioContext()
      } catch {
        return
      }
    } else {
      void audio.current?.close()
      audio.current = undefined
    }
    setMuted(!muted)
  }

  return (
    <div className={Style.inbox}>
      <div role="status" data-inbox-state={view.state} className={Style.status}>
        {describe(view.state)}
      </div>
      <label>
        <span>{t('phoneInboxApps')}</span>
        <input
          value={packages}
          data-inbox-apps=""
          autoComplete="off"
          spellCheck={false}
          maxLength={2064}
          disabled={live}
          placeholder={t('phoneInboxExample')}
          onChange={(event) => setPackages(event.currentTarget.value)}
        />
      </label>
      {!valid && packages && <span role="alert">{t('phoneInboxAppsInvalid')}</span>}
      {!live && (
        <>
          <label>
            <span>{t('phoneInboxPairing')}</span>
            <input
              value={pairing}
              data-inbox-pairing=""
              autoComplete="off"
              spellCheck={false}
              maxLength={8}
              onChange={(event) => setPairing(event.currentTarget.value.toLowerCase())}
            />
          </label>
          <label className={Style.check}>
            <input
              type="checkbox"
              checked={body}
              data-inbox-body=""
              onChange={(event) => setBody(event.currentTarget.checked)}
            />
            {t('phoneInboxBody')}
          </label>
        </>
      )}
      {'code' in view && (
        <strong>
          {t('phoneInboxCode')} <bdi data-inbox-code="">{view.code}</bdi>
        </strong>
      )}
      {view.state === 'active' && (
        <>
          <label className={Style.check}>
            <input type="checkbox" data-inbox-mute="" checked={muted} onChange={toggleMute} />
            {t('phoneInboxMute')}
          </label>
          <div>{body ? t('phoneInboxShown') : t('phoneInboxHidden')}</div>
        </>
      )}
      <div className={Style.actions}>
        {!live && (
          <button
            type="button"
            data-inbox-start=""
            disabled={!valid || !/^[0-9a-f]{8}$/.test(pairing)}
            onClick={() =>
              setConfirm({
                command: 'start',
                key: deviceKey,
                androidAttachment: attachment,
                pairing,
                apps,
                body,
              })
            }
          >
            {t('phoneInboxStart')}
          </button>
        )}
        {view.state === 'active' && (
          <>
            {body && (
              <button type="button" data-inbox-hide="" onClick={() => stop('paused')}>
                {t('phoneInboxHide')}
              </button>
            )}
            <button type="button" data-inbox-pause="" onClick={() => stop('paused')}>
              {t('phoneInboxPause')}
            </button>
          </>
        )}
        {(live || view.state !== 'off') && (
          <button type="button" data-inbox-revoke="" onClick={() => stop('off')}>
            {t('phoneInboxRevoke')}
          </button>
        )}
      </div>
      {view.state === 'active' &&
        (view.items.length === 0 ? (
          <p>{t('phoneInboxEmpty')}</p>
        ) : (
          <ul>
            {view.items.map((item) => (
              <li key={item.app + '/' + item.id}>
                <bdi>{item.app}</bdi>
                <span dir="auto">{body ? item.body || t('phoneInboxNoBody') : t('phoneInboxHidden')}</span>
              </li>
            ))}
          </ul>
        ))}
      <ConfirmDialog
        visible={!!confirm}
        title={t('phoneInboxStart')}
        message={
          confirm
            ? t('phoneInboxConfirm', {
                device: deviceKey,
                apps: confirm.apps.join(', '),
                visibility: confirm.body ? t('phoneInboxShown') : t('phoneInboxHidden'),
              })
            : ''
        }
        confirmLabel={t('phoneInboxContinue')}
        onCancel={() => setConfirm(undefined)}
        onConfirm={() => void start()}
      />
    </div>
  )
})

export default observer(function PhoneNotifications() {
  const [choice, setChoice] = useState('')
  const devices = store.targets.filter(notificationDevice)
  const id = (row: (typeof devices)[number]) => row.key + '/' + row.androidAttachment
  const device = devices.find((row) => id(row) === choice)
  useEffect(() => {
    const hide = () => {
      if (document.hidden) setChoice('')
    }
    document.addEventListener('visibilitychange', hide)
    return () => document.removeEventListener('visibilitychange', hide)
  }, [])
  return (
    <div data-phone-inbox="">
      <p>{t('phoneInboxScope')}</p>
      <label className={Style.device}>
        <span>{t('phoneInboxDevice')}</span>
        <select
          data-inbox-device=""
          value={device ? choice : ''}
          disabled={!devices.length}
          onChange={(event) => setChoice(event.currentTarget.value)}
        >
          <option value="">{devices.length ? t('phoneInboxChoose') : t('phoneInboxMissing')}</option>
          {devices.map((row) => (
            <option key={id(row)} value={id(row)}>
              {row.name} · {row.key}
            </option>
          ))}
        </select>
      </label>
      {choice && !device && <p role="status">{t('phoneInboxDisconnected')}</p>}
      {device && (
        <>
          <p>{t('phoneInboxHow')}</p>
          <Inbox key={choice} deviceKey={device.key} attachment={device.androidAttachment} />
        </>
      )}
    </div>
  )
})
