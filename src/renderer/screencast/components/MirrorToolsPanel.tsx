import type { ReactNode, SelectHTMLAttributes } from 'react'
import UiToolbar, { UiToolbarSpace } from '@scrcpy-plus/ui-toolbar/react'
import Style from './Toolbar.module.scss'
import MirrorOpacityControl from './MirrorOpacityControl'
import MirrorFrameControl from './MirrorFrameControl'

interface Props {
  id: string
  expanded: boolean
  onCollapse(): void
  children: ReactNode
  footer: ReactNode
}

export default function MirrorToolsPanel({ id, expanded, children, footer, onCollapse }: Props) {
  return (
    <div id={id} className={Style.panel} data-visible={expanded}
      aria-hidden={!expanded} inert={!expanded}>
      <UiToolbar className={Style.container}>
        {children}
        {footer && <>
          <UiToolbarSpace />
          <div className={Style.details}>{footer}</div>
        </>}
        <MirrorOpacityControl />
        <MirrorFrameControl onCollapse={onCollapse} />
      </UiToolbar>
    </div>
  )
}

export function MirrorToolsSelect({ label, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return <label className={Style.resolution}>
    {label}
    <select {...props} />
  </label>
}
