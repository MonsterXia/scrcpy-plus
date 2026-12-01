// SPDX-License-Identifier: MIT
import { useEffect, useRef, type CSSProperties } from 'react'
import ImageViewer, { type IOptions } from './index.js'

interface Props extends IOptions {
  style?: CSSProperties
  className?: string
  onCreate?: (viewer: ImageViewer) => void
}
export default function LunaImageViewer({ style, className, onCreate, image, theme = 'light', initialCoverage = 0.9, zoomOnWheel = true }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<ImageViewer | null>(null)
  useEffect(() => {
    const viewer = new ImageViewer(host.current!, { image, theme, initialCoverage, zoomOnWheel })
    instance.current = viewer
    onCreate?.(viewer)
    return () => { instance.current = null; viewer.destroy() }
  }, [])
  useEffect(() => {
    instance.current?.setOption({ theme, initialCoverage, zoomOnWheel, image })
  }, [image, theme, initialCoverage, zoomOnWheel])
  return <div ref={host} className={className} style={style} />
}
