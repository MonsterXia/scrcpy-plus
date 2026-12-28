// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { desktopAccess, parseStep, type WorkflowStep } from 'common/automation/workflow'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './AutomationPanel.module.scss'

type Tap = Extract<WorkflowStep, { action: 'tap' }>
interface Props {
  step?: Tap
  suggestion?: { label: string; role: string }
  save: (value: WorkflowStep) => void
  close: () => void
}

export const WorkflowTap = observer(function WorkflowTap({ step, suggestion, save, close }: Props) {
  const point = step && 'x' in step ? step : undefined
  const target = step && 'label' in step ? step : undefined
  const [resourceId, setResourceId] = useState(step && 'resourceId' in step ? step.resourceId : '')
  const [mode, setMode] = useState(resourceId ? 'resourceId' : point ? 'point' : 'label')
  const [x, setX] = useState(String(point?.x ?? ''))
  const [y, setY] = useState(String(point?.y ?? ''))
  const [orientation, setOrientation] = useState<string>(point?.orientation ?? '')
  const [label, setLabel] = useState(target?.label ?? '')
  const [role, setRole] = useState(target?.role ?? '')
  const [delay, setDelay] = useState(String(step?.delayMs ?? 0))
  const [invalid, setInvalid] = useState(false)
  const apply = () => {
    const fields =
      mode === 'point'
        ? {
            x: x === '' ? NaN : Number(x),
            y: y === '' ? NaN : Number(y),
            ...(orientation && { orientation }),
          }
        : mode === 'resourceId'
        ? { resourceId }
        : { label, ...(role && { role }) }
    const delayMs = delay === '' ? NaN : Number(delay)
    try {
      save(
        parseStep(
          {
            action: 'tap',
            ...fields,
            ...(step?.platform && { platform: step.platform }),
            ...(delayMs !== 0 || step?.delayMs !== undefined ? { delayMs } : {}),
          },
          desktopAccess,
        ),
      )
    } catch {
      setInvalid(true)
    }
  }
  return (
    <Dialog
      title={t(step ? 'flowEditTap' : 'flowAddTap')}
      onDismiss={close}
      footer={
        <DialogFooter>
          <button type="button" data-tone="primary" data-action="flow-save-tap" onClick={apply}>
            {t(step ? 'save' : 'flowAdd')}
          </button>
          <button type="button" data-action="flow-cancel-tap" onClick={close}>
            {t('cancel')}
          </button>
        </DialogFooter>
      }
    >
      <div className={Style.tapEditor} onChange={() => setInvalid(false)}>
        {suggestion && (
          <section className={Style.suggestion}>
            <strong>{t('flowSuggestedTarget', suggestion)}</strong>
            <div className={Style.bar}>
              <button
                type="button"
                data-action="flow-use-target"
                onClick={() => {
                  setLabel(suggestion.label)
                  setRole(suggestion.role)
                  setMode('label')
                  setInvalid(false)
                }}
              >
                {t('flowUseTarget')}
              </button>
              <button
                type="button"
                data-action="flow-keep-point"
                onClick={() => {
                  setMode('point')
                  setInvalid(false)
                }}
              >
                {t('flowKeepPoint')}
              </button>
            </div>
          </section>
        )}
        <label>
          {t('flowLocate')}
          <select data-flow="locator" value={mode} onChange={(e) => setMode(e.currentTarget.value)}>
            <option value="label">{t('flowByLabel')}</option>
            <option value="resourceId">{t('flowByResource')}</option>
            <option value="point">{t('flowByPoint')}</option>
          </select>
        </label>
        {mode === 'point' ? (
          <>
            <div className={Style.coordinates}>
              <label>
                {t('flowRatioX')}
                <input
                  data-flow="x"
                  type="number"
                  min="0"
                  max="1"
                  step="any"
                  value={x}
                  onChange={(e) => setX(e.currentTarget.value)}
                />
              </label>
              <label>
                {t('flowRatioY')}
                <input
                  data-flow="y"
                  type="number"
                  min="0"
                  max="1"
                  step="any"
                  value={y}
                  onChange={(e) => setY(e.currentTarget.value)}
                />
              </label>
            </div>
            <label>
              {t('flowDirectionLock')}
              <select
                data-flow="orientation"
                value={orientation}
                onChange={(e) => setOrientation(e.currentTarget.value)}
              >
                <option value="">{t('flowAnyOrientation')}</option>
                <option value="portrait">{t('flowPortrait')}</option>
                <option value="landscape">{t('flowLandscape')}</option>
              </select>
            </label>
            <p>{t('flowPointRisk')}</p>
          </>
        ) : mode === 'resourceId' ? (
          <>
            <label>
              {t('flowResourceId')}
              <input
                data-flow="resource-id"
                autoComplete="off"
                maxLength={255}
                spellCheck={false}
                value={resourceId}
                onChange={(e) => setResourceId(e.currentTarget.value)}
              />
            </label>
            <p>{t('flowResourceHint')}</p>
          </>
        ) : (
          <>
            <label>
              {t('flowLabel')}
              <input
                data-flow="label"
                autoComplete="off"
                maxLength={255}
                value={label}
                onChange={(e) => setLabel(e.currentTarget.value)}
              />
            </label>
            <label>
              {t('flowRole')}
              <input
                data-flow="role"
                autoComplete="off"
                maxLength={255}
                value={role}
                onChange={(e) => setRole(e.currentTarget.value)}
              />
            </label>
            <p>{t('flowLabelHint')}</p>
          </>
        )}
        <label>
          {t('flowBeforeTap')}
          <input
            data-flow="delay"
            type="number"
            min="0"
            max="5000"
            value={delay}
            onChange={(e) => setDelay(e.currentTarget.value)}
          />
        </label>
        {invalid && <p role="alert">{t(mode === 'resourceId' ? 'flowResourceInvalid' : 'flowInvalidTap')}</p>}
      </div>
    </Dialog>
  )
})
