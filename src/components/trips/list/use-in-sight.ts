'use client'

import { useCallback, useState } from 'react'

/** Whether an element is in sight, such as a button at the top that has a double further down. */
export function useInSight() {
  const [isInSight, setIsInSight] = useState(true)
  const watch = useCallback((element: HTMLElement | null) => {
    if (!element) return
    const observer = new IntersectionObserver(entries => setIsInSight(entries[entries.length - 1].isIntersecting))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { isInSight, watch }
}
