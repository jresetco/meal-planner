'use client'

import { useDeviceSwitch } from './use-device-switch'

/** Whether a trip's recipes are unfolded, remembered on this device. Folded to begin with. */
export const useRecipesOpen = (tripId: string) => useDeviceSwitch(`trip-recipes-open:${tripId}`)
