import { useEffect, useState, type ReactNode, type SelectHTMLAttributes } from 'react'
import { observer } from 'mobx-react-lite'
import type { PaneLayout } from 'common/mergedPane'
import { t } from 'common/util'
import UiToolbar, { UiToolbarSpace } from '@scrcpy-plus/ui-toolbar/react'
import Style from './Toolbar.module.scss'
import MirrorOpacityControl from './MirrorOpacityControl'
import MirrorFrameControl from './MirrorFrameControl'
import MirrorCrop from './MirrorCrop'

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
        <MergedPaneLayout onCollapse={onCollapse} />
        {children}
        {footer && <>
          <UiToolbarSpace />
          <div className={Style.details}>{footer}</div>
        </>}
        <MirrorCrop onCollapse={onCollapse} />
        <MirrorOpacityControl />
        <MirrorFrameControl onCollapse={onCollapse} />
      </UiToolbar>
    </div>
  )
}

const MergedPaneLayout = observer(function MergedPaneLayout({ onCollapse }: { onCollapse(): void }) {
  const [state, setState] = useState<{ layout: string; revision: number; canEnlarge: boolean }>()
  useEffect(() => {
    const heading = document.getElementById('merged-mirror-label')
    if (!heading) return
    const read = () => {
      const { layout, revision, count, live, role } = heading.dataset
      // A hidden pane can retain hover/focus and never start its auto-hide
      // timer. Do not resurrect those controls when restoring the layout.
      if (role === 'thumbnail') onCollapse()
      setState(layout ? { layout, revision: Number(revision),
        canEnlarge: Number(count) > 1 && live !== 'false' && !role } : undefined)
    }
    const changes = new MutationObserver(read)
    changes.observe(heading, { attributes: true, attributeFilter: ['data-revision'] })
    read()
    return () => changes.disconnect()
  }, [])
  if (!state) return null
  return <>
    {state.canEnlarge && <button type="button" data-pane-spotlight="" className={Style.enterBorderless}
      title={t('mergedPanePrimary')} onClick={() => {
        void main.mergedPane({ action: 'spotlight', revision: state.revision }).catch(console.error)
        onCollapse()
      }}>{t('mergedPaneSpotlight')}</button>}
    <MirrorToolsSelect label={t('mergedPaneLayout')} data-merged-layout="" value={state.layout}
      onChange={event => {
        const layout = event.currentTarget.value as PaneLayout
        void main.mergedPane({ action: 'layout', layout, revision: state.revision }).catch(console.error)
        onCollapse()
      }}>
      <option value="row">{t('mergedPaneRow')}</option>
      <option value="column">{t('mergedPaneColumn')}</option>
      <option value="grid">{t('mergedPaneGrid')}</option>
    </MirrorToolsSelect>
  </>
})

export function MirrorToolsSelect({ label, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return <label className={Style.resolution}>
    {label}
    <select {...props} />
  </label>
}
