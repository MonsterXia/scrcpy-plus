// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { maxDevices } from 'common/automation/workflow'
import { datasetMatches, type ProjectDataset } from 'common/automation/projectDataset'
import Style from './EnvironmentDataset.module.scss'

interface Props {
  names: string[]
  temporary?: string[]
  datasets: ProjectDataset[]
  value?: ProjectDataset
  change: (dataset?: ProjectDataset) => void
}

type Row = ProjectDataset['rows'][number]

function newRow(rows: Row[]): Row {
  let number = 1
  while (number < maxDevices && rows.some(row => row.name.trim() === t('flowRowNumber', { number }))) number++
  return { name: t('flowRowNumber', { number }), values: {} }
}

export const EnvironmentDataset = observer(function EnvironmentDataset({ names, temporary = [], datasets, value, change }: Props) {
  const saved = datasets.find(item => item.id === value?.id)
  const draft = saved ? undefined : value
  const choose = (id: string) => change(id === 'new'
    ? { id: window.crypto.randomUUID(), name: '', sensitive: [...names], rows: [newRow([])] }
    : datasets.find(item => item.id === id))

  function markSensitive(key: string, checked: boolean) {
    if (!draft) return
    const sensitive = checked ? [...draft.sensitive, key] : draft.sensitive.filter(name => name !== key)
    // Remove previously typed values even if the user later unchecks the column.
    const rows = draft.rows.map(row => {
      const values = { ...row.values }
      delete values[key]
      return { ...row, values }
    })
    change({ ...draft, sensitive, rows })
  }

  function edit(index: number, next: Row) {
    if (draft) change({ ...draft, rows: draft.rows.map((row, i) => i === index ? next : row) })
  }

  if (!names.length && !value) return null
  return (
    <section className={Style.dataset}>
      <label>
        {t('datasetTitle')}
        <select data-flow="environment-dataset" value={saved?.id ?? (draft ? 'new' : '')}
          onChange={event => choose(event.currentTarget.value)}>
          <option value="">{t('datasetNone')}</option>
          {datasets.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
          {!!names.length && <option value="new">{t('datasetNew')}</option>}
        </select>
      </label>
      {saved && <div data-flow="dataset-summary">
        <p>{t('datasetColumns', { names: Object.keys(saved.rows[0].values).join(', ') || '—' })}</p>
        <p>{t('datasetSecrets', { names: saved.sensitive.join(', ') || '—' })}</p>
        <p>{t('datasetRows', { names: saved.rows.map(row => row.name).join(', ') })}</p>
        {(!datasetMatches(saved, names) || temporary.some(key => !saved.sensitive.includes(key))) &&
          <p role="alert" data-flow="dataset-mismatch">{t('datasetMismatch')}</p>}
      </div>}
      {draft && <>
        <label>
          {t('datasetName')}
          <input data-flow="dataset-name" maxLength={64} autoComplete="off" value={draft.name}
            onChange={event => change({ ...draft, name: event.currentTarget.value })} />
        </label>
        <fieldset>
          <legend>{t('datasetSensitive')}</legend>
          <p>{t('datasetHint')}</p>
          <div className={Style.columns}>
            {names.map(key => <label key={key}>
              <input type="checkbox" data-dataset-sensitive={key} checked={draft.sensitive.includes(key)}
                disabled={temporary.includes(key)} onChange={event => markSensitive(key, event.currentTarget.checked)} />
              {key}
            </label>)}
          </div>
        </fieldset>
        {draft.rows.map((row, index) => (
          <div key={index} className={Style.row} data-dataset-row={index}
            role="group" aria-label={t('flowRowNumber', { number: index + 1 })}>
            <label>
              {t('flowRowName')}
              <input data-dataset-row-name="" maxLength={48} autoComplete="off" value={row.name}
                onChange={event => edit(index, { ...row, name: event.currentTarget.value })} />
            </label>
            {names.filter(key => !draft.sensitive.includes(key)).map(key => <label key={key}>
              {key}
              <input data-dataset-value={key} maxLength={16384} autoComplete="off" spellCheck={false} aria-required="true"
                value={Object.hasOwn(row.values, key) ? row.values[key] : ''}
                onChange={event => edit(index, { ...row, values: { ...row.values, [key]: event.currentTarget.value } })} />
            </label>)}
            <button type="button" data-action="dataset-remove-row" disabled={draft.rows.length === 1}
              onClick={() => change({ ...draft, rows: draft.rows.filter((_, i) => i !== index) })}>
              {t('datasetRemoveRow')}
            </button>
          </div>
        ))}
        <button type="button" data-action="dataset-add-row" disabled={draft.rows.length >= maxDevices}
          onClick={() => change({ ...draft, rows: [...draft.rows, newRow(draft.rows)] })}>
          {t('datasetAddRow')}
        </button>
      </>}
    </section>
  )
})
