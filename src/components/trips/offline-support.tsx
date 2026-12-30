'use client'

import { useEffect } from 'react'
import { startOutbox } from './data/offline'
import { reloadForNewVersion, removeWorker, startWorker } from './data/offline/worker'

/** On every page: sends the list changes that wait, and has the trip list open without a connection. */
export function OfflineSupport({ hasWorker }: {
  /** False takes the service worker off this device again. */
  hasWorker: boolean
}) {
  useEffect(startOutbox, [])
  useEffect(() => {
    if (!hasWorker) return void removeWorker()
    void startWorker()
    return reloadForNewVersion()
  }, [hasWorker])
  return null
}
