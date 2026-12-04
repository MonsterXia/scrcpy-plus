import { useLayoutEffect, useState, type PropsWithChildren } from 'react'
import Style from './Panel.module.scss'

export default function Panel({
  id,
  active,
  children,
}: PropsWithChildren<{ id: string; active: boolean }>) {
  const [mounted, setMounted] = useState(active)
  useLayoutEffect(() => {
    if (active) setMounted(true)
  }, [active])

  return (
    <section
      id={`panel-${id}`}
      className={Style.panel}
      data-panel={id}
      inert={!active}
      aria-hidden={!active}
    >
      {(active || mounted) && children}
    </section>
  )
}
