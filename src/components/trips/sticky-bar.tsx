'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'

/**
 * On a phone, stays at the top while the page scrolls; on wider screens it is
 * just a box. Its height goes into `--sticky-top` on its parent, so that the
 * headings that stick below it (`STICKY_HEADING`) never slide under it, also
 * when it grows by a line.
 */
export function StickyBar({ isHidden = false, children }: { isHidden?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = ref.current
    const parent = bar?.parentElement
    if (!bar || !parent) return
    const publish = () => parent.style.setProperty('--sticky-top', `${bar.offsetHeight}px`)
    publish()
    const observer = new ResizeObserver(publish)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])
  return (
    <div
      ref={ref}
      hidden={isHidden}
      data-sticky-bar
      className="max-md:sticky max-md:top-0 max-md:z-10 max-md:-mx-4 max-md:border-b max-md:bg-gray-50 max-md:px-4 max-md:py-2 print:hidden"
    >
      {children}
    </div>
  )
}

/**
 * For what scrolls under the bar: a control in it that gets the focus stops
 * below the bar and heading. (Scroll padding on the page would do the same, but
 * would also make a field in the bar scroll the page back to its top.)
 */
export const BELOW_STICKY = 'max-md:[&_:is(input,button)]:scroll-mt-[calc(var(--sticky-top,0px)+3rem)]'

/** For a heading that sticks below the bar on a phone. A pixel of overlap hides the seam. */
export const STICKY_HEADING =
  'max-md:sticky max-md:top-[calc(var(--sticky-top,0px)-1px)] max-md:z-[5] max-md:-mx-4 max-md:bg-gray-50 max-md:px-5 max-md:py-2 print:static print:mx-0 print:bg-transparent print:px-1'
