// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { getLocale, t } from 'common/util'
import { ComparisonGallery, type Picture } from './ComparisonViewport'
import { renderSheet } from './comparisonSheet'
import { orderSamples } from './orderSamples'
import Style from './CompareScreens.module.scss'

const Preview = observer(function Preview({ pictures, close }: { pictures: Picture[]; close: () => void }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const note = t('compareDemoMark')
  useEffect(() => {
    const job = new AbortController()
    let src: string | undefined
    const items = pictures.map(({ name, shot }) => ({ name, note, png: shot.png }))
    void renderSheet(items, '', job.signal).then(blob => {
      if (job.signal.aborted) return
      src = URL.createObjectURL(blob)
      setUrl(src)
    }).catch(() => { if (!job.signal.aborted) setFailed(true) })
    return () => {
      job.abort()
      if (src) URL.revokeObjectURL(src)
    }
  }, [pictures, note])

  return <Dialog title={t('compareDemoPreview')} size="wide" onDismiss={close} contentClassName={Style.demoPreview}
    footer={<DialogFooter><button type="button" onClick={close}>{t('close')}</button></DialogFooter>}>
    {failed ? <p role="alert">{t('compareDemoError')}</p> : url ?
      <img src={url} alt={t('compareDemoPreview')} onError={() => setFailed(true)} /> :
      <p role="status">{t('workspaceLoading')}</p>}
  </Dialog>
})

export default observer(function ComparisonDemo({ close }: { close: () => void }) {
  const [pictures, setPictures] = useState<Picture[]>()
  const [failed, setFailed] = useState(false)
  const [preview, setPreview] = useState(false)
  const locale = getLocale()

  // The device page still receives discovery updates behind this modal. A file
  // dropped anywhere must never reach the window's package installer.
  useLayoutEffect(() => {
    const preventDrop = (event: DragEvent) => event.preventDefault()
    document.addEventListener('drop', preventDrop, true)
    return () => document.removeEventListener('drop', preventDrop, true)
  }, [])
  useEffect(() => {
    let active = true
    void orderSamples().then(items => {
      if (active) setPictures(items)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [locale])

  return <Dialog title={t('compareDemoTitle')} size="wide" closeLabel={t('compareDemoExit')} onDismiss={close}
    footer={<DialogFooter><button type="button" onClick={close}>{t('compareDemoExit')}</button></DialogFooter>}>
    <p className={Style.hint}>{t('compareDemoHint')}</p>
    {failed ? <p role="alert">{t('compareDemoError')}</p> : !pictures ?
      <p role="status">{t('workspaceLoading')}</p> : <>
        {preview && <Preview pictures={pictures} close={() => setPreview(false)} />}
        <ComparisonGallery panes={pictures} failed={() => setFailed(true)} action={
          <button type="button" onClick={() => setPreview(true)}>{t('compareDemoCollage')}</button>
        } />
      </>}
  </Dialog>
})
