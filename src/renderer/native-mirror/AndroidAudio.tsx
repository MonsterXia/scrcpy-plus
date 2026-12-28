import { observer } from 'mobx-react-lite'
import { useEffect, useRef, useState } from 'react'
import { defaultPlayback, type AndroidPlaybackPreferences, type SoundState } from 'common/androidAudio'
import { t } from 'common/util'
import Style from '../screencast/components/Toolbar.module.scss'
import AudioStyle from './AndroidAudio.module.scss'
import AndroidRecording from './AndroidRecording'
import { DevicePlayer } from './DevicePlayer'

export default observer(function AndroidAudio({ connected }: { connected: boolean }) {
  const [state, setState] = useState<SoundState>('off')
  const [stopping, setStopping] = useState(false)
  const [levels, setLevels] = useState(defaultPlayback)
  const [persistence, setPersistence] = useState<'available' | 'temporary' | 'failed'>('available')
  const revision = useRef(0)
  const player = useRef<DevicePlayer | undefined>(undefined)
  const failed = useRef(false)
  const playing = state === 'playing' || state === 'quiet'
  const active = playing || state === 'starting'

  function apply(current: DevicePlayer, value: AndroidPlaybackPreferences) {
    current.volume(value.volume)
    current.mute(value.muted)
    setLevels(value)
  }
  function adjust(next: AndroidPlaybackPreferences | null) {
    const current = player.current
    if (!current) return
    apply(current, next ?? defaultPlayback)
    if (persistence === 'temporary') return
    const request = ++revision.current
    const latest = () => current === player.current && revision.current === request
    void main.androidPlaybackPreferences(next).then(saved => {
      if (latest()) setPersistence(saved ? 'available' : 'temporary')
    }).catch(() => { if (latest()) setPersistence('failed') })
  }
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
    setState('starting')
    try {
      const context = new AudioContext({ sampleRate: 48000 })
      const current = player.current = new DevicePlayer(context)
      current.mute(true)
      const unavailable = () => { if (current === player.current) stop(true) }
      const deadline = window.setTimeout(unavailable, 5000)
      void Promise.all([context.resume(), main.androidPlaybackPreferences()]).then(([, saved]) => {
        if (current !== player.current) return
        apply(current, saved ?? defaultPlayback)
        setPersistence(saved ? 'available' : 'temporary')
        return main.androidAudio(true)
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
    {playing && <>
      <button type="button" className={Style.retryVideo} onClick={() => adjust({ ...levels, muted: !levels.muted })}>
        {t(levels.muted ? 'androidSoundUnmute' : 'androidSoundMute')}
      </button>
      <label className={AudioStyle.volume}>
        {t('androidSoundVolume')}
        <input type="range" min="0" max="100" value={levels.volume} aria-label={t('androidSoundVolume')}
          onChange={event => adjust({ ...levels, volume: event.currentTarget.valueAsNumber })} />
        <output>{levels.volume}%</output>
      </label>
      <button type="button" className={Style.retryVideo} onClick={() => adjust(null)}>{t('androidSoundReset')}</button>
      {persistence !== 'available' && <p role="status" className={Style.modeHint}>
        {t(persistence === 'temporary' ? 'androidSoundTemporary' : 'settingsSaveFailed')}
      </p>}
    </>}
    <p className={Style.modeHint} role="status">
      {t(playing ? levels.muted ? 'androidSoundMuted' : 'androidSoundPlaying' :
        state === 'starting' ? 'androidSoundStarting' : state === 'unsupported' ? 'androidSoundUnsupported' :
        state === 'unavailable' ? 'androidSoundUnavailable' : state === 'interrupted' ? 'androidSoundInterrupted' : 'androidSoundOff')}
      {state === 'quiet' && <> {t('androidSoundQuiet')}</>}
    </p>
  </>
})
