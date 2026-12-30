// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import usePackageDrop from '../lib/usePackageDrop'
import MirrorMediaDrop from '../components/MirrorMediaDrop'
import Screencast, { ScreencastStatus } from './components/Screencast'
import Toolbar from './components/Toolbar'
import statusStyles from '../components/MirrorStatus.module.scss'
import styles from './components/Screencast.module.scss'
import store from './store'

export default observer(function MirrorPage() {
  const [attempt, setAttempt] = useState(0)
  const session = store.session
  usePackageDrop(session?.target)

  useEffect(() => {
    const lifetime = new AbortController()
    const close = () => lifetime.abort()
    window.addEventListener('pagehide', close)
    void store.open(lifetime.signal)
    return () => {
      window.removeEventListener('pagehide', close)
      close()
    }
  }, [attempt])

  const mediaDrop = <MirrorMediaDrop platform="harmony" connected={!!session && store.captureState === 'ready'} />
  if (store.disconnected) return <>
    {mediaDrop}
    <div className={`${styles.container} ${statusStyles.theme}`} data-loading="true">
      <ScreencastStatus disconnected />
    </div>
  </>

  return <>
    {mediaDrop}
    <Toolbar />
    {session && <Screencast key={session.target.key} session={session} />}
    {store.failed && <div className={`${styles.container} ${statusStyles.theme}`} data-failed="true">
      <ScreencastStatus onRetry={() => setAttempt(value => value + 1)} />
    </div>}
  </>
})
