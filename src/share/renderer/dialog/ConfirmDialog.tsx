// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useId } from 'react'
import { t } from '../../common/i18n'
import { Dialog, DialogFooter } from './Dialog'

export interface ConfirmDialogProps {
  visible: boolean
  title: string
  message: string
  confirmLabel?: string
  onCancel: () => void
  onConfirm: () => void
}

export default observer(function ConfirmDialog({
  visible, title, message, confirmLabel, onCancel, onConfirm,
}: ConfirmDialogProps) {
  const messageId = useId()
  return <Dialog alert visible={visible} title={title} descriptionId={messageId} onDismiss={onCancel}
    footer={<DialogFooter>
      <button type="button" data-confirm-cancel="" onClick={onCancel}>{t('cancel')}</button>
      <button type="button" data-confirm-accept="" data-tone="danger" onClick={onConfirm}>{confirmLabel || t('ok')}</button>
    </DialogFooter>}>
    <p id={messageId}>{message}</p>
  </Dialog>
})
