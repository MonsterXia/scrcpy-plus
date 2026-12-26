// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import useHapDrop from '../lib/useHapDrop'
import Screencast, { ScreencastStatus } from './components/Screencast'
import Toolbar from './components/Toolbar'
import statusStyles from '../components/MirrorStatus.module.scss'
import styles from './components/Screencast.module.scss'
import store from './store'

export default observer(function MirrorPage() {
  const [attempt, setAttempt] = useState(0)
  const session = store.session
  useHapDrop(session?.target.key, session?.target.connectionGeneration)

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

  if (store.disconnected) return <div className={`${styles.container} ${statusStyles.theme}`} data-loading="true">
    <ScreencastStatus disconnected />
  </div>

  return <>
    <Toolbar />
    {session && <Screencast key={session.target.key} session={session} />}
    {store.failed && <div className={`${styles.container} ${statusStyles.theme}`} data-failed="true">
      <ScreencastStatus onRetry={() => setAttempt(value => value + 1)} />
    </div>}
  </>
})
