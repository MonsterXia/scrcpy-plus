// SPDX-License-Identifier: MIT
import type { PropsWithChildren, ReactNode } from 'react'
import Style from './ToolWindow.module.scss'

interface ToolWindowProps extends PropsWithChildren {
  theme: string
  className?: string
  title?: string
  description?: string
  actions?: ReactNode
}

export default function ToolWindow({
  theme,
  className,
  title,
  description,
  actions,
  children,
}: ToolWindowProps) {
  const hasActions = actions != null && typeof actions !== 'boolean'

  return (
    <main
      className={[Style.frame, className].filter(Boolean).join(' ')}
      data-tool-window
      data-theme={theme}
    >
      {title && (
        <header className={Style.header}>
          <div className={Style.intro}>
            <h1>{title}</h1>
            {description && <p>{description}</p>}
          </div>
          {hasActions && <div className={Style.actions}>{actions}</div>}
        </header>
      )}
      {children}
    </main>
  )
}
