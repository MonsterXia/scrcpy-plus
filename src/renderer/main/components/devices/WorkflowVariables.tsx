// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import type { WorkflowCommand, WorkflowVariableRow } from 'common/automation/desktopWorkflow'
import { variableTarget } from 'common/automation/workflowRetry'
import { variableRowError } from 'common/automation/workflowVariables'
import Style from './AutomationPanel.module.scss'

export type WorkflowBindings = Pick<
  Extract<WorkflowCommand, { command: 'run' }>,
  'variables' | 'variableRows' | 'variableTargets'
>

// An empty cell inherits the default. Never send empty strings as overrides.
function edit(values: Record<string, string>, key: string, value: string) {
  const next = { ...values, [key]: value }
  if (!value) delete next[key]
  return next
}

export function useWorkflowBindings(targets: ITarget[], devices: string[], names: string[]) {
  const identities = names.length ? devices.map(device => variableTarget(targets, device)) : []
  const scopeFor = (keys: string[], connections: typeof identities) => JSON.stringify([keys, connections, names])
  const scope = scopeFor(devices, identities)
  const empty = (): WorkflowBindings => ({
    variables: {},
    ...(names.length && identities.every(id => id !== undefined) ? { variableTargets: identities } : {}),
  })
  const [draft, setDraft] = useState(() => ({ scope, data: empty() }))
  const update = (data: WorkflowBindings) => setDraft({ scope, data })
  const clear = () => update(empty())
  // Reset during rendering so switching away and back cannot revive old inputs,
  // even if a reconnect reuses the same device key.
  if (scope !== draft.scope) {
    const next = empty()
    // A freshly typed single group can precede device selection. Once
    // assigned, even deselecting the last device must discard those values.
    if (draft.scope === scopeFor([], []) && next.variableTargets?.length && !draft.data.variableRows)
      next.variables = draft.data.variables
    update(next)
  }
  const { data } = draft
  const { variables, variableRows } = data
  const error = names.length && !data.variableTargets ? 'device' :
    variableRows ? variableRowError(names, devices, variables, variableRows) :
    names.some(key => !Object.hasOwn(variables, key)) ? 'value' : undefined
  return { devices, names, data, update, clear, error, ready: !error }
}

interface Props {
  kind: 'run' | 'retry'
  bindings: ReturnType<typeof useWorkflowBindings>
  name: (key: string) => string
}

export const WorkflowVariables = observer(function WorkflowVariables({ kind, bindings, name }: Props) {
  const { devices, names, data, update, clear, error } = bindings
  const { variables, variableRows: rows } = data
  const [preview, setPreview] = useState(false)
  useEffect(() => setPreview(false), [data])
  const toggle = () => {
    if (rows) return clear()
    update({
      ...data,
      variableRows: devices.map((device, i) => ({
        device, name: t('flowRowNumber', { number: i + 1 }), values: {},
      })),
    })
  }
  const change = (index: number, patch: Partial<WorkflowVariableRow>) => {
    update({ ...data, variableRows: rows?.map((row, i) => i === index ? { ...row, ...patch } : row) })
  }
  const inputs = (values: Record<string, string>, index?: number) => (
    <div className={Style.variableCells}>
      {names.map(key => (
        <label key={key}>
          <span>{key}</span>
          <input
            type={preview ? 'text' : 'password'}
            spellCheck={false}
            autoComplete="new-password"
            maxLength={16384}
            data-variable={index === undefined ? key : undefined}
            data-row-variable={index !== undefined ? key : undefined}
            placeholder={index === undefined ? undefined :
              t(Object.hasOwn(variables, key) ? 'flowRowInherited' : 'flowRowRequired')}
            value={Object.hasOwn(values, key) ? values[key] : ''}
            onChange={e => {
              const next = edit(values, key, e.currentTarget.value)
              if (index === undefined) update({ ...data, variables: next })
              else change(index, { values: next })
            }}
          />
        </label>
      ))}
    </div>
  )

  return (
    <div className={Style.variables} data-bindings={kind}>
      <div className={Style.bar}>
        <h3>{t('flowVariables')}</h3>
        <button type="button" data-action="flow-rows" aria-pressed={!!rows} disabled={!devices.length} onClick={toggle}>
          {t('flowRows')}
        </button>
        {rows && (
          <button type="button" data-action="flow-preview-values" aria-pressed={preview}
            onClick={() => setPreview(!preview)} onBlur={() => setPreview(false)}>
            {t('flowPreviewValues')}
          </button>
        )}
        <button type="button" data-action="flow-clear-values" onClick={clear}>
          {t('flowClearValues')}
        </button>
      </div>
      <p>{t(rows ? 'flowRowsHint' : 'flowVariablesHint')}</p>
      {rows && <strong>{t('flowDefaults')}</strong>}
      {inputs(variables)}
      {rows?.map((row, i) => (
        <div key={i} className={Style.variableRow} data-variable-row={i} role="group"
          aria-label={t('flowRowNumber', { number: i + 1 })}>
          <div className={Style.variableCells}>
            <label>
              {t('flowRowName')}
              <input type="text" data-row-name autoComplete="off" maxLength={48}
                value={row.name} onChange={e => change(i, { name: e.currentTarget.value })} />
            </label>
            <label>
              {t('flowRowTarget')}
              <select data-row-device value={row.device} title={name(row.device)}
                onChange={e => change(i, { device: e.currentTarget.value })}>
                {devices.map(device => <option key={device} value={device}>{name(device)}</option>)}
              </select>
            </label>
          </div>
          {inputs(row.values, i)}
        </div>
      ))}
      {error && (rows || error === 'device') && (
        <p data-flow="row-error" role="alert">
          {t(error === 'device' ? 'flowRowDeviceError' : error === 'name' ? 'flowRowNameError' : 'flowRowValueError')}
        </p>
      )}
    </div>
  )
})
