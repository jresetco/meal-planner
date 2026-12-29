'use client'

import { staplesApi, useResource } from '../data'

/** The note for an ingredient that won't be on the list because the household always has it. */
export function useStapleNotes(): (name: string) => string | undefined {
  const { data: staples } = useResource(staplesApi.list)
  const alwaysHave = new Set(
    staples
      ?.filter(staple => staple.isActive && staple.mode === 'ALWAYS_HAVE')
      .map(staple => staple.ingredientName.toLowerCase())
  )
  return name => (alwaysHave.has(name.toLowerCase()) ? 'pantry staple' : undefined)
}
