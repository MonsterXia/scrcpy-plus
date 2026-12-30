// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { WorkflowTap } from './WorkflowTap'
import { WorkflowWait } from './WorkflowWait'
import { actionNames, platformName, targetSummary } from 'common/automation/workflowLabels'
import { phonePlatforms } from 'common/automation/phone'
import { t } from 'common/util'
import { desktopAccess, directions, maxSteps, parseStep, workflowKeys } from 'common/automation/workflow'
import { invalidLinkStep } from 'common/automation/workflowLink'
import type { WorkflowStep } from 'common/automation/workflow'
import Style from './AutomationPanel.module.scss'

function keyNames() {
  return {
    up: t('flowSwipeUp'),
    down: t('flowSwipeDown'),
    left: t('flowSwipeLeft'),
    right: t('flowSwipeRight'),
    tab: t('flowTab'),
    enter: t('flowEnter'),
    backspace: t('flowBackspace'),
  }
}
function point(x: number, y: number) {
  return Math.round(x * 1000) / 10 + '%, ' + Math.round(y * 1000) / 10 + '%'
}
export function stepSummary(step: WorkflowStep) {
  if (step.action === 'open_link') return step.app + ' · ' + step.url.split('?')[0]
  if ('control' in step || step.action === 'wait_gone') return targetSummary(step)
  if ('resourceId' in step) return step.resourceId
  if ('text' in step) return step.text
  if ('name' in step) return step.name
  if ('app' in step) return t('flowProjectApp', { app: step.app })
  if ('variable' in step) return step.variable
  if ('label' in step) return step.role ? step.label + ' · ' + step.role : step.label
  if ('direction' in step) return keyNames()[step.direction]
  if ('key' in step) return keyNames()[step.key]
  if ('ms' in step) return t('flowDelay', { ms: step.ms })
  if ('x' in step) {
    const at = point(step.x, step.y)
    const value =
      step.action === 'swipe'
        ? at + ' → ' + point(step.toX, step.toY) + ' · ' + t('flowDuration', { ms: step.durationMs })
        : step.action === 'scroll'
        ? at + ' · ' + point(step.dx, step.dy)
        : at
    return step.orientation
      ? t(step.orientation === 'portrait' ? 'flowPortrait' : 'flowLandscape') + ' · ' + value
      : value
  }
  return ''
}

type EditorAction = 'tap' | 'wait_clickable' | 'wait_gone'

const AddStep = observer(function AddStep({
  add,
  edit,
  hasControls,
}: {
  add: (step: WorkflowStep) => void
  edit: (action: EditorAction) => void
  hasControls: boolean
}) {
  const [action, setAction] = useState<WorkflowStep['action']>('assert_text')
  const [value, setValue] = useState('')
  const [invalid, setInvalid] = useState(false)
  const needsControl = action === 'wait_clickable' && !hasControls
  const choices = action === 'swipe' ? directions : action === 'key' ? workflowKeys : undefined
  const field = {
    assert_text: 'text',
    assert_not_text: 'text',
    wait: 'text',
    wait_clickable: '',
    wait_gone: '',
    tap: '',
    assert_app: 'name',
    open_app: 'name',
    open_link: '',
    type: 'variable',
    pause: 'ms',
    swipe: 'direction',
    key: 'key',
    observe: '',
    home: '',
    back: '',
    scroll: '',
  }[action]
  const hint =
    action === 'assert_app'
      ? t('flowBundle')
      : action === 'open_app'
      ? t('flowApp')
      : action === 'type'
      ? t('flowVarName')
      : action === 'pause'
      ? t('flowPauseHint')
      : t('flowText')
  const submit = () => {
    if (action === 'tap' || action === 'wait_clickable' || action === 'wait_gone') return edit(action)
    const input = value.trim() || choices?.[0]
    try {
      const params = field ? { [field]: field === 'ms' ? Number(input) : input } : {}
      add(parseStep({ action, ...params }, desktopAccess))
      setValue('')
      setInvalid(false)
    } catch {
      setInvalid(true)
    }
  }
  return (
    <>
      <form
        className={Style.add}
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <select
          aria-label={t('flowAction')}
          data-flow="action"
          value={action}
          onChange={(e) => {
            setAction(e.currentTarget.value as WorkflowStep['action'])
            setValue('')
            setInvalid(false)
          }}
        >
          {Object.entries(actionNames())
            .filter(([name]) => name !== 'scroll' && name !== 'open_link')
            .map(([name, label]) => (
              <option key={name} value={name}>
                {label}
              </option>
            ))}
        </select>
        {choices ? (
          <select
            data-flow="value"
            aria-label={t('flowParam')}
            value={value || choices[0]}
            onChange={(e) => setValue(e.currentTarget.value)}
          >
            {choices.map((key) => (
              <option key={key} value={key}>
                {keyNames()[key]}
              </option>
            ))}
          </select>
        ) : (
          field && (
            <input
              data-flow="value"
              aria-label={hint}
              placeholder={hint}
              value={value}
              type={action === 'pause' ? 'number' : 'text'}
              maxLength={255}
              autoComplete="off"
              onChange={(e) => {
                setInvalid(false)
                setValue(e.currentTarget.value)
              }}
            />
          )
        )}
        <button type="submit" data-action="flow-add" disabled={needsControl || (!!field && !choices && !value.trim())}>
          <span aria-hidden="true">+</span>
          {t('flowAdd')}
        </button>
      </form>
      {needsControl && <p>{t('flowWaitNeedsControl')}</p>}
      {invalid && <p role="alert">{t('flowInvalidStep')}</p>}
    </>
  )
})

export const WorkflowSteps = observer(function WorkflowSteps({
  steps,
  controls,
  change,
  suggestions,
  editControl,
  editLinks,
}: {
  steps: WorkflowStep[]
  controls: string[]
  change: (steps: WorkflowStep[]) => void
  suggestions: WeakMap<WorkflowStep, { label: string; role: string }>
  editControl: (control: string) => void
  editLinks: () => void
}) {
  const labels = actionNames()
  const [editing, setEditing] = useState<{ action: EditorAction; index: number }>()
  const selected = editing && steps[editing.index]
  const save = (step: WorkflowStep) => {
    if (!editing) return
    const next = steps.slice()
    next[editing.index] = step
    change(next)
    setEditing(undefined)
  }
  const withPlatform = (index: number, value: string) => {
    const current = steps[index]
    const next = { ...current }
    const platform = phonePlatforms.find(item => item === value)
    if (platform) next.platform = platform
    else delete next.platform
    return steps.map((step, i) => i === index ? next : step)
  }
  const setPlatform = (index: number, value: string) => {
    const next = withPlatform(index, value)
    const suggestion = suggestions.get(steps[index])
    if (suggestion) suggestions.set(next[index], suggestion)
    change(next)
  }
  const moved = (index: number, by: number) => {
    const next = steps.slice()
    const [step] = next.splice(index, 1)
    next.splice(index + by, 0, step)
    return next
  }
  const links = steps.some(step => step.action === 'open_link')
  return (
    <>
      {!steps.length && <p className={Style.empty}>{t('flowEmpty')}</p>}
      {!!steps.length && (
        <ol className={Style.steps}>
          {steps.map((step, index) => (
            <li key={index} data-step={step.action}>
              <span className={Style.index}>{index + 1}</span>
              <strong>{labels[step.action]}</strong>
              <span className={Style.value}>
                {stepSummary(step)}
                {step.action === 'tap' && 'x' in step && (
                  <small className={Style.tapHint}>
                    {t(suggestions.has(step) ? 'flowHasSuggestion' : 'flowReviewPoint')}
                  </small>
                )}
              </span>
              {!!step.delayMs && <small>{t('flowDelay', { ms: step.delayMs })}</small>}
              <select
                data-flow="step-platform"
                aria-label={t('flowStepPlatform', { index: index + 1 })}
                title={t('flowStepPlatform', { index: index + 1 })}
                value={step.platform ?? ''}
                disabled={step.action === 'open_link'}
                onChange={event => setPlatform(index, event.currentTarget.value)}
              >
                <option value="" disabled={links && invalidLinkStep(withPlatform(index, '')) >= 0}>{t('flowAllPlatforms')}</option>
                {phonePlatforms.map(platform => (
                  <option key={platform} value={platform}
                    disabled={links && invalidLinkStep(withPlatform(index, platform)) >= 0}>{platformName(platform)}</option>
                ))}
              </select>
              <div className={Style.order}>
                {step.action === 'open_link' && (
                  <button type="button" data-action="flow-edit-link" onClick={editLinks}
                    style={{ width: 'auto', paddingInline: 6, fontSize: 'inherit' }}>{t('edit')}</button>
                )}
                {(step.action === 'wait_clickable' || step.action === 'wait_gone') && (
                  <button type="button" data-action="flow-edit-wait" onClick={() => setEditing({ action: step.action, index })}>
                    {t('edit')}
                  </button>
                )}
                {'control' in step ? (
                  <button type="button" data-action="flow-edit-control" onClick={() => editControl(step.control)}>
                    {t('flowEditControl')}
                  </button>
                ) : step.action === 'tap' && (
                  <button type="button" data-action="flow-edit-tap" onClick={() => setEditing({ action: 'tap', index })}>
                    {t('edit')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!index || (links && invalidLinkStep(moved(index, -1)) >= 0)}
                  aria-label={t('flowUp')}
                  title={t('flowUp')}
                  onClick={() => change(moved(index, -1))}
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={index === steps.length - 1 || (links && invalidLinkStep(moved(index, 1)) >= 0)}
                  aria-label={t('flowDown')}
                  title={t('flowDown')}
                  onClick={() => change(moved(index, 1))}
                >
                  ↓
                </button>
                <button
                  type="button"
                  aria-label={t('flowRemove')}
                  title={t('flowRemove')}
                  onClick={() => change(steps.filter((_, i) => i !== index))}
                >
                  ×
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {steps.length < maxSteps ? (
        <AddStep add={(step) => change([...steps, step])} hasControls={!!controls.length}
          edit={action => setEditing({ action, index: steps.length })} />
      ) : (
        <p>{t('flowLimit')}</p>
      )}
      {editing && editing.action !== 'tap' && (
        <WorkflowWait action={editing.action} controls={controls}
          step={selected?.action === 'wait_clickable' || selected?.action === 'wait_gone' ? selected : undefined}
          close={() => setEditing(undefined)} save={save} />
      )}
      {editing?.action === 'tap' && (
        <WorkflowTap
          step={selected?.action === 'tap' ? selected : undefined}
          suggestion={selected && suggestions.get(selected)}
          close={() => setEditing(undefined)}
          save={save}
        />
      )}
    </>
  )
})
