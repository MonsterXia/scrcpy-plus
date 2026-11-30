// SPDX-License-Identifier: MIT
import { useEffect, useSyncExternalStore } from 'react'
import FilePreview from '../components/FilePreview'
import { getVideoUrl, subscribeVideo, videoTitle } from './store'
import styles from './App.module.scss'

export default function App() {
  const url = useSyncExternalStore(subscribeVideo, getVideoUrl)
  const name = videoTitle(url)
  useEffect(() => { preload.setTitle(name) }, [name])

  return (
    <main className={styles.player}>
      <FilePreview file={{ name, mime: 'video/*' }} url={url} autoPlay />
    </main>
  )
}
