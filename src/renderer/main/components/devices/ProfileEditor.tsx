// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import { aliasLength, saveProfile, type Profile } from './deviceProfiles'
import Style from './Devices.module.scss'

interface Props {
  initial: Profile
  original: string
  present: boolean
  dismiss: () => void
}

export default observer(function ProfileEditor({ initial, original, present, dismiss }: Props) {
  const [alias, setAlias] = useState(initial.alias)
  const [favorite, setFavorite] = useState(initial.favorite)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  async function submit() {
    if (saving || !present) return
    setSaving(true)
    try {
      await saveProfile({ id: initial.id, alias, favorite })
      dismiss()
    } catch {
      setFailed(true)
      setSaving(false)
    }
  }
  return <Dialog size="compact" title={t('profileTitle')} onDismiss={saving ? undefined : dismiss}
    closeLabel={t('close')} footer={<DialogFooter>
      <button type="button" disabled={saving || !present} data-tone="primary"
        data-action="save-profile" onClick={() => void submit()}>{t('save')}</button>
      <button type="button" disabled={saving} onClick={dismiss}>{t('cancel')}</button>
    </DialogFooter>}>
    <div className={Style.profile}>
      <p>{t('profileOriginal', { name: original })}</p>
      <label>{t('profileAlias')}
        <input type="text" value={alias} maxLength={aliasLength} disabled={saving}
          placeholder={t('profilePlaceholder')} onChange={e => setAlias(e.target.value)} />
      </label>
      <label><input type="checkbox" checked={favorite} disabled={saving}
        onChange={e => setFavorite(e.target.checked)} /> {t('profileFavorite')}</label>
      {!present && <p role="alert">{t('profileUnstable')}</p>}
      {failed && <p role="alert">{t('profileFailed')}</p>}
    </div>
  </Dialog>
})
