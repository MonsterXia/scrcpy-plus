// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { compatibleRows, type Filters } from './compatibilityRecords'
import Style from './Compatibility.module.scss'

const all: Filters = { desktop: '', system: '', connection: '', feature: '' }

export const Compatibility = observer(function Compatibility({ close }: { close: () => void }) {
  const [filters, setFilters] = useState(all)
  const [failed, setFailed] = useState('')
  const rows = compatibleRows(filters)
  const fields = { desktop: t('compatDesktop'), system: t('compatSystem'),
    connection: t('compatConnection'), feature: t('compatFeature') }
  const choices = {
    desktop: { windows: 'Windows', macos: 'macOS' },
    system: { android: t('mcpAndroid'), harmony: t('mcpHarmony'), ios: 'iOS' },
    connection: { usb: 'USB', wireless: t('plusWireless') },
    feature: { discovery: t('compatDiscovery'), mirror: t('screencast'), control: t('compatControl'),
      tools: t('compatTools'), runner: 'WDA Runner' },
  }
  const states = { physical: t('compatPhysical'), simulated: t('compatSimulated'),
    limited: t('compatLimited'), untested: t('compatUntested') }

  function requirement(row: typeof rows[number]) {
    if (row.system === 'ios') return row.features.includes('discovery')
      ? t('compatApple') : t('compatRunner')
    if (row.system === 'harmony') return t(row.connection === 'usb' ? 'compatHdc' : 'compatHdcNetwork')
    return t(row.connection === 'usb' ? 'compatAdb' : 'compatAdbNetwork')
  }

  async function open(url: string) {
    setFailed('')
    try { await main.openExternal(url) }
    catch { setFailed(url) }
  }

  return <Dialog title={t('compatibilityTitle')} size="wide" onDismiss={close} footer={<DialogFooter>
    <button type="button" data-action="compatibility-close" onClick={close}>{t('close')}</button>
  </DialogFooter>}>
    <div className={Style.help} data-help="compatibility">
      <p>{t('compatScope')}</p>
      <div className={Style.filters}>
        {(Object.keys(fields) as (keyof Filters)[]).map(key => <label key={key}>
          {fields[key]}
          <select data-filter={key} value={filters[key]}
            onChange={event => setFilters({ ...filters, [key]: event.currentTarget.value })}>
            <option value="">{t('compatAll')}</option>
            {Object.entries(choices[key]).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>)}
      </div>
      <div className={Style.summary}>
        <strong role="status">{rows.length ? t('compatCount', { count: rows.length }) : t('compatEmpty')}</strong>
        <button type="button" data-action="compatibility-reset" onClick={() => setFilters(all)}>{t('compatReset')}</button>
      </div>
      {rows.map(row => {
        const title = [choices.desktop[row.desktop], choices.system[row.system], choices.connection[row.connection],
          row.features.map(key => choices.feature[key]).join(' / ')].join(' · ')
        return <article data-compatibility key={title + row.version} data-state={row.state}>
          <header><h3>{title}</h3><strong>{states[row.state]}</strong></header>
          <p>{requirement(row)}</p>
          <p>{row.finding}</p>
          <div className={Style.source}>
            <span>{row.version} · <time dateTime={row.date}>{row.date}</time></span>
            <button type="button" data-action="compatibility-source" title={row.source}
              onClick={() => void open(row.url)}>{t('compatSource')}</button>
          </div>
          {failed === row.url && <p role="alert">{t('compatFailed', { path: row.source })}</p>}
        </article>
      })}
    </div>
  </Dialog>
})

export default function CompatibilityHelp() {
  const [visible, setVisible] = useState(false)
  useEffect(() => main.on('openCompatibility', () => setVisible(true)), [])
  return visible ? <Compatibility close={() => setVisible(false)} /> : null
}
