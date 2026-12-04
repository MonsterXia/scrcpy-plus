import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { StatusIcon } from '../../../components/MirrorStatus'
import mirror from '../../../components/MirrorStatus.module.scss'
import styles from './loading.module.scss'

export const PannelLoading = observer(function PanelLoading({ showLabel }: { showLabel?: boolean }) {
  const label = t('workspaceLoading')
  return (
    <div className={`${styles.centered} ${mirror.theme}`} role="status" aria-label={label}>
      <StatusIcon busy />
      {showLabel && <span>{label}</span>}
    </div>
  )
})
