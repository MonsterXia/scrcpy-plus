// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef } from 'react'

export function useWindowResize(resizeCallback: () => void) {
  const current = useRef(resizeCallback)
  useLayoutEffect(() => {
    current.current = resizeCallback
  }, [resizeCallback])

  useEffect(() => {
    const listener = () => current.current()
    window.addEventListener('resize', listener)
    return () => window.removeEventListener('resize', listener)
  }, [])
}
