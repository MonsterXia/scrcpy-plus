import { observer } from 'mobx-react-lite'
import { useEffect, useRef, useState } from 'react'
import type { SoundState } from 'common/androidAudio'
import { t } from 'common/util'
import Style from '../screencast/components/Toolbar.module.scss'
import AndroidRecording from './AndroidRecording'
import { DevicePlayer } from './DevicePlayer'

export default observer(function AndroidAudio({ connected }: { connected: boolean }) {
  const [state, setState] = useState<SoundState>('off')
  const [stopping, setStopping] = useState(false)
  const [muted, setMuted] = useState(false)
  const player = useRef<DevicePlayer | undefined>(undefined)
  const failed = useRef(false)
  const playing = state === 'playing' || state === 'quiet'
  const active = playing || state === 'starting'

  function release() {
    player.current?.close()
    player.current = undefined
  }
  function stop(error = false) {
    failed.current = error
    release()
    setState(error ? 'interrupted' : 'off')
    // Wait for the previous off event and server cleanup before creating a new player.
    setStopping(true)
    void main.androidAudio(false).catch(() => {}).finally(() => setStopping(false))
  }
  function enable() {
    failed.current = false
    setMuted(false)
    setState('starting')
    try {
      const context = new AudioContext({ sampleRate: 48000 })
      const current = player.current = new DevicePlayer(context)
      const unavailable = () => { if (current === player.current) stop(true) }
      const deadline = window.setTimeout(unavailable, 5000)
      void context.resume().then(() => {
        if (current === player.current) return main.androidAudio(true)
      }).catch(unavailable).finally(() => window.clearTimeout(deadline))
    } catch { stop(true) }
  }
  useEffect(() => {
    if (!connected && player.current) stop(true)
  }, [connected])
  useEffect(() => {
    const status = main.on('androidAudioState', (next: SoundState) => {
      if (next === 'playing' || next === 'quiet' || next === 'starting') {
        if (!player.current) return
      } else release()
      if (!failed.current) setState(next)
    })
    const sound = main.on('androidAudioData', (data: Uint8Array, sequence: number) => {
      try { player.current?.play(data) }
      catch { stop(true) }
      finally { void main.androidAudioAck(sequence).catch(() => {}) }
    })
    return () => {
      status()
      sound()
      if (player.current) {
        release()
        void main.androidAudio(false).catch(() => {})
      }
    }
  }, [])

  return <>
    <AndroidRecording connected={connected} sound={playing} />
    <button type="button" className={Style.retryVideo} disabled={!connected || stopping}
      onClick={() => active ? stop() : enable()}>
      {t(active ? 'androidSoundDisable' : 'androidSoundEnable')}
    </button>
    {playing && <button type="button" className={Style.retryVideo} onClick={() => {
      player.current?.mute(!muted)
      setMuted(!muted)
    }}>{t(muted ? 'androidSoundUnmute' : 'androidSoundMute')}</button>}
    <p className={Style.modeHint} role="status">
      {t(playing ? muted ? 'androidSoundMuted' : 'androidSoundPlaying' :
        state === 'starting' ? 'androidSoundStarting' : state === 'unsupported' ? 'androidSoundUnsupported' :
        state === 'unavailable' ? 'androidSoundUnavailable' : state === 'interrupted' ? 'androidSoundInterrupted' : 'androidSoundOff')}
      {state === 'quiet' && <> {t('androidSoundQuiet')}</>}
    </p>
  </>
})
