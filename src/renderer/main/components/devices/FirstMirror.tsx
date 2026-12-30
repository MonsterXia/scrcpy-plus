// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { ITarget, MirrorPlatform, MirrorSession } from 'common/types'
import { mirrorStartAction } from 'common/mirrorSession'
import { t } from 'common/util'
import Style from './FirstMirror.module.scss'

function candidate(device: ITarget, platform?: MirrorPlatform) {
  // HDC reports a route generation but does not always identify its transport.
  return device.platform === platform && (device.transport === 'usb' ||
    (platform === 'harmony' && device.transport === undefined))
}
function generation(device: ITarget) {
  const value = device.platform === 'android' ? device.androidAttachment : device.connectionGeneration
  if (value && Number.isSafeInteger(value) && value > 0) return value
}

export function sameAttachment(expected: ITarget, targets: ITarget[]) {
  const matches = targets.filter(target => target.key === expected.key)
  const current = matches[0]
  return matches.length === 1 && candidate(current, expected.platform) && current.state === 'ready' &&
    !current.ambiguousIdentity && !!generation(current) && generation(current) === generation(expected)
}

interface Props {
  open: boolean
  toggle(open: boolean): void
  targets: ITarget[]
  label(key: string): string
  sessions: MirrorSession[]
  errors: string[]
  unavailable: boolean
  busy: boolean
  demo(): void
  diagnose(platform: MirrorPlatform): void
  start(device: ITarget): void
  focus(session: MirrorSession): void
}

function progress(device: ITarget | undefined, session: MirrorSession | undefined, lost: boolean) {
  if (lost || device?.ambiguousIdentity || session?.cleanupOnly) return 'lost'
  if (!device) return 'connect'
  if (device.state === 'unauthorized' || device.state === 'waiting') return 'authorize'
  if (device.state !== 'ready' || !generation(device)) return 'lost'
  if (!session) return 'ready'
  switch (session.state) {
    case 'authorizing': return 'authorize'
    case 'starting': return 'waiting'
    case 'running':
      return session.firstMirror && session.firstMirror.generation === generation(device) ? session.firstMirror.phase : 'waiting'
    default: return 'lost'
  }
}

export default observer(function FirstMirror(props: Props) {
  const { open, toggle, targets, sessions, busy, label } = props
  const [platform, setPlatform] = useState<MirrorPlatform>()
  const [key, setKey] = useState<string>()
  const [failed, setFailed] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLButtonElement>(null)
  const restore = useRef(false)
  const devices = targets.filter(device => candidate(device, platform))
  // Keep the user's device through disconnect, even if another phone is now the only one.
  const onlyKey = devices.length === 1 ? devices[0].key : undefined
  useEffect(() => {
    if (onlyKey && !key) setKey(onlyKey)
  }, [onlyKey, key])
  useLayoutEffect(() => {
    if (!restore.current) return
    restore.current = false
    if (open) first.current?.focus()
    else trigger.current?.focus()
  }, [open])
  function choose(next?: MirrorPlatform) {
    setKey(undefined)
    setPlatform(next)
  }
  function change(next: boolean) {
    restore.current = true
    choose()
    toggle(next)
    if (!next) {
      setFailed(false)
      void main.setMainStore('firstMirrorDismissed', true).catch(() => setFailed(true))
    }
  }
  if (!open) return <div className={Style.entry}>
    <button type="button" data-action="first-mirror-open" ref={trigger}
      onClick={() => change(true)}>{t('firstMirrorTitle')}</button>
    {failed && <span role="alert">{t('firstMirrorSaveFailed')}</span>}
  </div>

  const device = devices.find(item => item.key === key)
  const matches = sessions.filter(item => item.deviceKey === key)
  const session = matches[0]
  const lost = props.unavailable || !!platform && props.errors.includes(platform) ||
    !!key && (!device || targets.filter(item => item.key === key).length !== 1) ||
    matches.length > 1 || !!session && (session.platform !== platform || !!session.temporaryAndroid)
  const phase = !platform ? 'choose' : progress(device, session, lost)
  const retry = !lost && device && sameAttachment(device, targets) && mirrorStartAction(session) === 'retry'
  const focus = !lost && session && !session.cleanupOnly && mirrorStartAction(session) === 'reuse'
  const message = {
    choose: t('firstMirrorChoose'),
    connect: devices.length ? t('firstMirrorPick') : t('firstMirrorConnect'),
    authorize: t('firstMirrorAuthorize'),
    ready: t('firstMirrorReady'),
    waiting: t('firstMirrorWaiting'),
    painted: t('firstMirrorPainted'),
    operated: t('firstMirrorOperated'),
    lost: t('firstMirrorLost'),
  }
  const names = { android: t('mcpAndroid'), harmony: t('mcpHarmony'), ios: t('mcpIphone') }
  const instructions = { android: t('firstMirrorAndroid'), harmony: t('firstMirrorHarmony'), ios: t('firstMirrorIos') }

  return <section className={Style.guide} data-first-mirror data-first-phase={phase} aria-labelledby="first-mirror-heading">
    <div className={Style.row}>
      <h2 id="first-mirror-heading">{t('firstMirrorTitle')}</h2>
      {(['android', 'harmony', 'ios'] as const).map(item => <button type="button" key={item}
        data-first-platform={item} ref={item === 'android' ? first : undefined}
        aria-pressed={platform === item} onClick={() => choose(item)}>{names[item]}</button>)}
      <button type="button" className={Style.skip} data-action="first-mirror-skip"
        onClick={() => change(false)}>{t('firstMirrorSkip')}</button>
    </div>
    {platform && <p>{instructions[platform]}</p>}
    {devices.length > 0 && <label className={Style.row}>{t('firstMirrorDevice')}
      <select value={device?.key ?? ''} onChange={event => setKey(event.target.value)}>
        {!device && <option disabled value="">{t('firstMirrorPick')}</option>}
        {devices.map((item, index) => <option key={index} value={item.key}>{label(item.key)}</option>)}
      </select>
    </label>}
    <div className={Style.row}>
      <strong aria-live="polite">{message[phase]}</strong>
      {device && (phase === 'ready' || retry) && <button type="button" data-action="first-mirror-start"
        disabled={busy} onClick={() => props.start(device)}>{t(retry ? 'plusRetry' : 'workspaceStartMirroring')}</button>}
      {focus && <button type="button" data-action="first-mirror-focus"
        disabled={busy} onClick={() => props.focus(session)}>{t('plusOpenWindow')}</button>}
      {phase === 'operated' && <button type="button" data-action="first-mirror-finish"
        disabled={busy} onClick={() => change(false)}>{t('firstMirrorFinish')}</button>}
      {platform && <button type="button" data-action="first-mirror-diagnose" aria-haspopup="dialog"
        disabled={busy} onClick={() => props.diagnose(platform)}>{t('diagTitle')}</button>}
      {!devices.length && <button type="button" data-action="first-mirror-demo"
        aria-haspopup="dialog" onClick={props.demo}>{t('firstMirrorDemo')}</button>}
    </div>
  </section>
})
