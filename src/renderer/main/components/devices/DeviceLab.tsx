// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useEffect, useState } from 'react'
import type { ITarget } from 'common/types'
import type { LabReading } from 'common/androidPerformance'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import store from '../../store'
import { Trends } from '../process/PerformanceTrends'
import { PerformanceHistory, type Point } from '../process/performanceHistory'
import { deviceLabels } from './deviceProfiles'
import Style from './DeviceLab.module.scss'

type Choice = { key: string; name: string; platform: ITarget['platform'] }
type Condition = 'waiting' | 'running' | 'unsupported' | 'error' | 'offline' | 'conflict' | 'stopped' | 'unauthorized'

function condition(device?: ITarget): Condition {
  if (!device) return 'offline'
  if (device.ambiguousIdentity || device.transientIdentity) return 'conflict'
  if (device.state === 'unauthorized') return 'unauthorized'
  if (device.state !== 'ready') return 'offline'
  if (device.platform !== 'android') return 'unsupported'
  return device.androidAttachment ? 'waiting' : 'conflict'
}

function status(state: Condition) {
  switch (state) {
    case 'running': return t('labConnected')
    case 'offline': return t('plusDeviceOffline')
    case 'conflict': return t('labConflict')
    case 'unauthorized': return t('plusAuthorizationRequired')
    case 'unsupported': return t('labUnsupported')
    case 'stopped': return t('labStopped')
    case 'error': return t('labUnavailable')
    case 'waiting': return t('labReading')
  }
}

function platform(choice: Choice) {
  return choice.platform === 'android' ? 'Android' : choice.platform === 'ios' ? 'iOS' : 'HarmonyOS'
}

const clock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

const Column = observer(function Column({ choice, state, attachment, toggle }: {
  choice: Choice
  state: Condition
  attachment?: number
  toggle: () => void
}) {
  const [last, setLast] = useState<LabReading>()
  const [points, setPoints] = useState<Point[]>([])
  const { key, name } = choice
  useEffect(() => {
    if (state !== 'waiting' || !attachment) return
    const id = crypto.randomUUID()
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let history = new PerformanceHistory()
    let previous: LabReading | undefined
    const read = async () => {
      const time = Date.now()
      const result: LabReading = await main.androidLab({ command: 'read', key, attachment, id })
        .catch(() => ({ sample: { state: 'unavailable' as const } }))
      if (!active) return
      const { sample, target, bundle } = result
      // Discovery can identify a different app even when /proc is denied.
      // Never put the previous app's peaks under the new label.
      const old = previous?.target
      if (sample.state === 'changed' || sample.state === 'gone' ||
          (bundle && previous && bundle !== previous.bundle) ||
          (target && old && (target.generation !== old.generation || target.user !== old.user ||
            target.uid !== old.uid || target.pid !== old.pid || target.name !== old.name)) ||
          (sample.state === 'ok' && previous?.sample.state === 'ok' && sample.start !== previous.sample.start)) {
        history = new PerformanceHistory()
        previous = undefined
      }
      if (sample.state === 'ok') previous = result
      history.append(time, sample)
      setLast(result)
      setPoints(history.points)
      timer = setTimeout(read, 2000)
    }
    void read()
    return () => {
      active = false
      clearTimeout(timer)
      void main.androidLab({ command: 'stop', id }).catch(() => {})
    }
  }, [key, attachment, state])

  const mode = state === 'waiting' && last ? last.sample.state === 'ok' ? 'running' : 'error' : state
  const app = last?.sample.state === 'ok' && last.bundle && last.target
  return <section className={Style.column} data-lab-column={key} data-state={mode} data-lab-count={points.length}>
    <strong>{name}</strong>
    <small>{platform(choice)} · {status(mode)}</small>
    {app && <span>{t('labForeground', { name: last.bundle, pid: app.pid })}</span>}
    {last?.sample.state === 'unavailable' && last.bundle && <span>{t('labAppName', { name: last.bundle })}</span>}
    {!!points.length && <Trends points={points} clock={clock} />}
    <button type="button" data-action="lab-stop" onClick={toggle}>
      {t(state === 'stopped' ? 'labRestart' : 'labStop')}
    </button>
  </section>
})

const Monitor = observer(function Monitor({ close }: { close: () => void }) {
  const [selected, setSelected] = useState<Choice[]>([])
  const [started, setStarted] = useState(false)
  const [stopped, setStopped] = useState<string[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const devices = store.targets.filter(target => target.transport !== 'receiver')
  const labels = deviceLabels(devices)
  const choices = [...labels.values()].map(({ device, detail }) =>
    ({ key: device.key, name: detail, platform: device.platform }))
  const available = selected.filter(item =>
    choices.some(choice => choice.key === item.key && choice.platform === item.platform))
  async function refresh() {
    setRefreshing(true)
    try { await store.refreshTargets() }
    finally { setRefreshing(false) }
  }
  return <Dialog size="wide" title={t('labTitle')} closeLabel={t('close')} onDismiss={close}
    footer={<DialogFooter>
      {!started && <button type="button" data-action="lab-start" data-tone="primary"
        disabled={available.length < 2}
        onClick={() => { setSelected(available); setStarted(true) }}>{t('labStart')}</button>}
      <button type="button" onClick={close}>{t('close')}</button>
    </DialogFooter>}>
    <div className={Style.lab}>
      <p>{t('labHint')}</p>
      <div className={Style.tools}>
        <small>{t('labPrivacy')}</small>
        <button type="button" disabled={refreshing} data-action="lab-refresh"
          onClick={() => void refresh()}>{t('refresh')}</button>
      </div>
      {store.targetsError && <p role="alert">{t('targetRefreshFailed')}</p>}
      {started ? <div className={Style.columns}>
        {selected.map(choice => {
          const matches = devices.filter(device => device.key === choice.key && device.platform === choice.platform)
          const paused = stopped.includes(choice.key)
          const state = paused ? 'stopped' : matches.length > 1 ? 'conflict' : condition(matches[0])
          const attachment = matches[0]?.androidAttachment
          return <Column key={JSON.stringify([choice.key, attachment, state])} choice={choice} state={state}
            attachment={attachment} toggle={() => setStopped(paused ? stopped.filter(k => k !== choice.key) : [...stopped, choice.key])} />
        })}
      </div> : <>
        {!choices.length && <p>{t('targetNotConnected')}</p>}
        {choices.map(choice => {
          const included = available.some(item => item.key === choice.key)
          return <label key={choice.key}>
            <input type="checkbox" data-lab-choice={choice.key} checked={included} disabled={!included && available.length >= 8}
              onChange={() => setSelected(included ? available.filter(item => item.key !== choice.key) : [...available, choice])} />
            {choice.name} · {platform(choice)}
          </label>
        })}
      </>}
    </div>
  </Dialog>
})

export default observer(function DeviceLab({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" data-action="lab" disabled={disabled} onClick={() => setOpen(true)}>{t('labTitle')}</button>
    {open && <Monitor close={() => setOpen(false)} />}
  </>
})
