'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useState, Suspense } from 'react'
import { clearPendingEmail } from '../login/pending-email'

export default function VerifyPage() {
  return (
    <Suspense>
      <VerifyPageInner />
    </Suspense>
  )
}

/**
 * Where the emailed link leads. The link works once, and mail scanners open the
 * links they find, so only a press of the button uses it.
 */
function VerifyPageInner() {
  const router = useRouter()
  const token = useSearchParams().get('token')
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState(token ? null : 'Missing magic link token.')

  const signIn = async () => {
    setIsBusy(true)
    try {
      const response = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })

      const data = await response.json()
      if (!response.ok || !data.success) {
        setError(data.error || 'Magic link is invalid or expired.')
        return
      }

      clearPendingEmail()
      const redirectTo =
        typeof data.redirectTo === 'string' && data.redirectTo
          ? data.redirectTo
          : '/'
      router.replace(redirectTo)
      router.refresh()
    } catch (err) {
      console.error('Error verifying magic link:', err)
      setError('Something went wrong. Please request a new link.')
    }
  }

  return (
    <div className="flex min-h-dvh justify-center bg-gray-50 px-4 pt-[calc(3rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] md:min-h-screen md:items-center md:py-0 dark:bg-gray-950">
      <div className="w-full max-w-md self-start rounded-lg border border-gray-200 bg-white p-5 text-center shadow-sm md:self-auto md:p-6 dark:border-gray-800 dark:bg-gray-900">
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100 mb-3">
          {error ? 'Sign-in failed' : 'Meal Planner'}
        </h1>
        {error ? (
          <>
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>
            <a
              href="/auth/login"
              className="mt-4 inline-block text-sm text-blue-600 hover:underline max-md:py-3 max-md:text-base max-md:underline"
            >
              Request a new link
            </a>
          </>
        ) : (
          <>
            <p className="mb-6 text-sm text-gray-700 dark:text-gray-300">
              Press the button to sign in on this device.
            </p>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void signIn()}
              className="w-full min-h-11 max-md:h-12 inline-flex justify-center items-center px-4 py-2 rounded-md text-sm max-md:text-base font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {isBusy ? 'Signing in…' : 'Sign in'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
