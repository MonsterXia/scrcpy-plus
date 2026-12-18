// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import useHapDrop from '../lib/useHapDrop'
import Screencast from './components/Screencast'
import Toolbar from './components/Toolbar'
import StatusCard from '../components/MirrorStatus'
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

  if (store.disconnected) return <div className={`${styles.container} ${statusStyles.theme}`}>
    <StatusCard title={t('plusSessionStopped')} description={t('plusConnectionWaiting')} busy setup={false} />
  </div>

  return <>
    <Toolbar />
    {session && <Screencast key={session.target.key} session={session} />}
    {store.failed && <div className={styles.container}>
      <div className={styles.error} role="alert">
        <p>{t('screencastStartFailed')}</p>
        <button onClick={() => setAttempt(value => value + 1)}>{t('screencastRetry')}</button>
      </div>
    </div>}
  </>
})
