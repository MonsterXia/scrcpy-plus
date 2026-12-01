// SPDX-License-Identifier: MIT
import type { MouseEventHandler } from 'react'

interface ToolbarIconProps {
  icon: string
  title: string
  onClick: MouseEventHandler<HTMLButtonElement>
  className?: string
  pressed?: boolean
  disabled?: boolean
  state?: '' | 'hover' | 'active'
}

export default function ToolbarIcon({
  icon, title, onClick, className, pressed, disabled, state,
}: ToolbarIconProps) {
  const itemClasses = [
    'luna-toolbar-item luna-toolbar-item-button',
    disabled && 'luna-toolbar-disabled',
    className,
  ]

  return (
    <div className={itemClasses.filter(Boolean).join(' ')}>
      <button
        type="button"
        className={state ? `luna-toolbar-${state}` : undefined}
        title={title}
        aria-label={title}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
      >
        <span aria-hidden="true" className="icon toolbar-icon">
          <span className={`icon-${icon}`} />
        </span>
      </button>
    </div>
  )
}
