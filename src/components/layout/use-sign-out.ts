'use client'

import { useRouter } from 'next/navigation'

/** Ends the session and goes to the sign-in page. */
export function useSignOut() {
  const router = useRouter()
  return async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' })
    } finally {
      router.replace('/auth/login')
      router.refresh()
    }
  }
}
