// SPDX-License-Identifier: MIT
import { createContext, useContext, useId } from 'react'
import type { PropsWithChildren } from 'react'
import { platformClass } from './appearance.js'
import type { IButtonState, INumberOptions } from './index.js'

type Change = (key: string, value: any, previous: any) => void
type Item = { disabled?: boolean; className?: string; onChange?: (value: any, previous: any) => void }
type Field<T> = Item & { keyName: string; value: T }
const Changes = createContext<Change | undefined>(undefined)

export default function LunaToolbar({ children, theme = 'light', className, onChange }: PropsWithChildren<{
  theme?: string; className?: string; onChange?: Change
}>) {
  return <Changes.Provider value={onChange}>
    <div className={['luna-toolbar', platformClass(), 'luna-toolbar-theme-' + theme, className].filter(Boolean).join(' ')}>
      {children}
    </div>
  </Changes.Provider>
}

function Wrapper({ kind, className, disabled, children }: PropsWithChildren<Item & { kind: string }>) {
  const classes = ['luna-toolbar-item', 'luna-toolbar-item-' + kind, disabled && 'luna-toolbar-disabled', className]
  return <div className={classes.filter(Boolean).join(' ')} inert={disabled}>{children}</div>
}

function useChange<T>(props: Field<T>) {
  const notify = useContext(Changes)
  return (value: string | boolean) => {
    props.onChange?.(value, props.value)
    notify?.(props.keyName, value, props.value)
  }
}

export function LunaToolbarText(props: Item & { text: string }) {
  return <Wrapper {...props} kind="text">{props.text}</Wrapper>
}

export function LunaToolbarButton(props: PropsWithChildren<Item & { onClick: () => void; state?: IButtonState }>) {
  return <Wrapper {...props} kind="button">
    <button type="button" disabled={props.disabled} onClick={props.onClick}
      className={props.state ? 'luna-toolbar-' + props.state : undefined}>{props.children}</button>
  </Wrapper>
}

export function LunaToolbarSelect(props: Field<string> & { title?: string; options: Record<string, string> }) {
  const change = useChange(props)
  return <Wrapper {...props} kind="select">
    <select title={props.title} disabled={props.disabled} value={props.value} onChange={e => change(e.currentTarget.value)}>
      {Object.entries(props.options).map(([label, value]) => <option key={label} value={value}>{label}</option>)}
    </select>
  </Wrapper>
}

export function LunaToolbarInput(props: Field<string> & { placeholder?: string }) {
  const change = useChange(props)
  return <Wrapper {...props} kind="input">
    <input type="text" disabled={props.disabled} placeholder={props.placeholder} value={props.value}
      onChange={e => change(e.currentTarget.value)} />
  </Wrapper>
}

export function LunaToolbarNumber(props: Field<number> & INumberOptions) {
  const change = useChange(props)
  return <Wrapper {...props} kind="number">
    <input type="number" min={props.min ?? 0} max={props.max ?? 10} step={props.step ?? 1}
      value={props.value} disabled={props.disabled} onChange={e => change(e.currentTarget.value)} />
  </Wrapper>
}

export function LunaToolbarSeparator(props: Item) { return <Wrapper {...props} kind="separator" /> }
export function LunaToolbarSpace(props: Item) { return <Wrapper {...props} kind="space" /> }
export function LunaToolbarHtml(props: PropsWithChildren<Item>) { return <Wrapper {...props} kind="html" /> }

export function LunaToolbarCheckbox(props: Field<boolean> & { label: string }) {
  const id = useId()
  const change = useChange(props)
  return <Wrapper {...props} kind="checkbox">
    <input type="checkbox" id={id} checked={props.value} disabled={props.disabled} onChange={e => change(e.currentTarget.checked)} />
    <label htmlFor={id}>{props.label}</label>
  </Wrapper>
}
