// SPDX-License-Identifier: MIT
import { Children, cloneElement, isValidElement, useId, useState } from 'react'
import type { PropsWithChildren, ReactElement, ReactNode } from 'react'
import { platform } from '@scrcpy-plus/luna-controls/platform'
import type { IOptions, INumberOptions } from './index.js'
import { markdown, matches, progress } from './format.js'

interface ItemProps {
  disabled?: boolean
  selected?: boolean
  onSelect?: () => void
  onChange?: (value: any, previous: any) => void
}
interface FieldProps<T> extends ItemProps { keyName: string; value: T; title: string; description?: string }
interface FilterItem {
  readonly key: string
  readonly value: unknown
  text(): string
}
interface PanelProps extends Omit<IOptions, 'filter'> {
  className?: string
  filter?: string | RegExp | ((item: FilterItem) => boolean)
  onChange?: (key: string, val: any, previous: any) => void
}

const part = (name: string) => 'luna-setting-' + name

export default function LunaSetting(props: PropsWithChildren<PanelProps>) {
  const [selected, select] = useState(-1)
  let previousSeparator = false
  const children = Children.map(props.children, (child, index) => {
    if (!isValidElement(child)) return null
    const element = child as ReactElement<Partial<FieldProps<unknown>>>
    const { keyName, value, title = '', description = '', onChange, onSelect } = element.props
    const text = () => title + '\n' + description
    const { filter } = props
    const included = typeof filter === 'function' ? filter({ key: keyName ?? '', value, text }) : matches(text(), filter)
    if (!included) return null
    const separator = child.type === LunaSettingSeparator
    if (separator && props.separatorCollapse && previousSeparator) return null
    previousSeparator = separator
    const events: ItemProps = { selected: selected === index, onSelect: () => { select(index); onSelect?.() } }
    if (keyName) events.onChange = (next, old) => {
      onChange?.(next, old)
      props.onChange?.(keyName, next, old)
    }
    return cloneElement(element, events)
  })
  return <div className={['luna-setting', part('theme-' + (props.theme || 'light')), part('platform-' + platform()), props.className].filter(Boolean).join(' ')}>{children}</div>
}

function Row({ type, state, children, extra, html }: {
  type: string; state: ItemProps; children?: ReactNode; extra?: string; html?: string
}) {
  const classes = ['item', 'item-' + type]
  if (extra) classes.push(extra)
  if (state.selected) classes.push('selected')
  if (state.disabled) classes.push('disabled')
  return <div className={classes.map(part).join(' ')} tabIndex={0} onClick={state.onSelect}
    dangerouslySetInnerHTML={html === undefined ? undefined : { __html: html }}>{children}</div>
}

function Field({ title, description, children }: { title?: string; description?: string; children: ReactNode }) {
  return <>
    <div className={part('title')}>{title}</div>
    {description !== undefined && <div className={part('description')} dangerouslySetInnerHTML={{ __html: markdown(description) }} />}
    <div className={part('control')}>{children}</div>
  </>
}

export function LunaSettingTitle(props: ItemProps & { title: string; level?: number }) {
  return <Row type="title" extra={'level-' + (props.level ?? 1)} state={props}>{props.title}</Row>
}
export function LunaSettingHtml(props: PropsWithChildren<ItemProps>) {
  return <Row type="html" state={props}>{props.children}</Row>
}
export function LunaSettingMarkdown(props: ItemProps & { markdown: string }) {
  return <Row type="markdown" state={props} html={markdown(props.markdown)} />
}
export function LunaSettingSeparator(_props: ItemProps) {
  return <div className={part('item') + ' ' + part('item-separator')} />
}
export function LunaSettingButton(props: ItemProps & { title?: string; description: string; onClick: () => void }) {
  return <Row type="button" state={props}><Field title={props.title}>
    <button type="button" disabled={props.disabled} onClick={props.onClick}>{props.description}</button>
  </Field></Row>
}
export function LunaSettingInput(props: FieldProps<string>) {
  return <Row type="input" state={props}><Field title={props.title} description={props.description || ''}>
    <input type="text" disabled={props.disabled} value={props.value} onChange={e => props.onChange?.(e.currentTarget.value, props.value)} />
  </Field></Row>
}
export function LunaSettingCheckbox(props: Omit<FieldProps<boolean>, 'title'> & { title?: string }) {
  const id = useId()
  return <Row type="checkbox" state={props}><Field title={props.description ? props.title : ''}>
    <input id={id} type="checkbox" checked={props.value} disabled={props.disabled} onChange={e => props.onChange?.(e.currentTarget.checked, props.value)} />
    <label htmlFor={id} dangerouslySetInnerHTML={{ __html: markdown(props.description || props.title) }} />
  </Field></Row>
}
export function LunaSettingSelect(props: FieldProps<string> & { options: Record<string, string> }) {
  return <Row type="select" state={props}><Field title={props.title} description={props.description || ''}>
    <div className={part('select')}><select disabled={props.disabled} value={props.value} onChange={e => props.onChange?.(e.currentTarget.value, props.value)}>
      {Object.entries(props.options).map(([label, val]) => <option key={label} value={val}>{label}</option>)}
    </select></div>
  </Field></Row>
}
export function LunaSettingNumber(props: FieldProps<number> & INumberOptions) {
  const { min = 0, max = Infinity, step = 1, value } = props
  const [empty, setEmpty] = useState(false)
  const input = <input type={props.range ? 'range' : 'number'} value={empty && !props.range && value === 0 ? '' : value}
    min={min} max={Number.isFinite(max) ? max : undefined} step={step} disabled={props.disabled} onChange={e => {
      setEmpty(e.currentTarget.value === '')
      props.onChange?.(Number(e.currentTarget.value), value)
    }} />
  return <Row type="number" state={props}><Field title={props.title} description={props.description || ''}>
    {props.range ? <>{min}<div className={part('range-container')}>
      <div className={part('range-track')}><div className={part('range-track-bar')}>
        <div className={part('range-track-progress')} style={{ width: progress(value, min, max) }} />
      </div></div>{input}</div><span className={part('value')}>{value}</span>/{max}</> : input}
  </Field></Row>
}
