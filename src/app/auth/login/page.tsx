'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useState, useSyncExternalStore, Suspense, type FormEvent } from 'react'
import { CODE_DIGITS, CODE_MINUTES } from '@/lib/sign-in/rules'
import { clearPendingEmail, readPendingEmail, savePendingEmail } from './pending-email'

const INPUT =
  'w-full px-3 py-2 max-md:h-12 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-base text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500'
const LABEL = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1'
const BUTTON =
  'w-full min-h-11 max-md:h-12 inline-flex justify-center items-center px-4 py-2 rounded-md text-sm max-md:text-base font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500'
const TEXT_BUTTON = 'min-h-11 text-sm max-md:text-base text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-60'

const neverChanges = () => () => {}

/** Send a sign-in request. Returns the answer, or the message to show. */
async function post(path: string, body: object): Promise<{ redirectTo?: string } | { error: string; status?: number }> {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await response.json()
    if (response.ok && data.success) return data
    return { error: data.error || 'Something went wrong. Please try again.', status: response.status }
  } catch {
    return { error: 'Something went wrong. Please try again.' }
  }
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginPageInner />
    </Suspense>
  )
}

function LoginPageInner() {
  const router = useRouter()
  const from = useSearchParams().get('from') || '/'
  // The phone may have closed the app while its owner was reading the email.
  const savedEmail = useSyncExternalStore(neverChanges, readPendingEmail, () => '')
  /** Where the email went; '' after "Use another email", null before anything was done here. */
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  /** The last request for an email was refused, because there were too many. */
  const [isLimited, setIsLimited] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const pendingEmail = sentTo ?? savedEmail

  const sendEmail = async (address: string) => {
    setIsBusy(true)
    setError(null)
    setNotice(null)
    const result = await post('/api/auth/request-link', { email: address, from })
    setIsBusy(false)
    // Too many emails were asked for, maybe by someone else: a code that already
    // arrived still works, so its field has to be there.
    const isLimited = 'error' in result && result.status === 429
    setIsLimited(isLimited)
    if ('error' in result) {
      setError(result.error)
      if (isLimited) setSentTo(address)
      return false
    }
    savePendingEmail(address)
    setSentTo(address)
    setCode('')
    return true
  }

  const submitEmail = (event: FormEvent) => {
    event.preventDefault()
    void sendEmail(email.trim())
  }

  const sendAgain = async () => {
    if (await sendEmail(pendingEmail)) setNotice('A new code is on its way.')
  }

  const submitCode = async (event: FormEvent) => {
    event.preventDefault()
    const digits = code.replace(/\D/g, '')
    setNotice(null)
    if (digits.length !== CODE_DIGITS) {
      setError(`Enter the ${CODE_DIGITS} digits from the email.`)
      return
    }
    setIsBusy(true)
    setError(null)
    const result = await post('/api/auth/verify-code', { email: pendingEmail, code: digits, from })
    if ('error' in result) {
      setIsBusy(false)
      setError(result.error)
      return
    }
    clearPendingEmail()
    router.replace(result.redirectTo || '/')
    router.refresh()
  }

  const useAnotherEmail = () => {
    clearPendingEmail()
    setSentTo('')
    setCode('')
    setError(null)
    setNotice(null)
  }

  return (
    // On a phone the form is near the top, where the keyboard doesn't cover it.
    <div className="flex min-h-dvh justify-center bg-gray-50 px-4 pt-[calc(3rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] md:min-h-screen md:items-center md:py-0 dark:bg-gray-950">
      <div className="w-full max-w-md self-start rounded-lg border border-gray-200 bg-white p-5 shadow-sm md:self-auto md:p-6 dark:border-gray-800 dark:bg-gray-900">
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100 mb-2">
          Meal Planner
        </h1>

        {pendingEmail ? (
          <>
            <p className="text-sm text-gray-600 dark:text-gray-400 mb-6 break-words">
              {isLimited
                ? `If an email to ${pendingEmail} has already arrived, open its link or type its code here.`
                : `If ${pendingEmail} is on the allowlist, an email with a link and an ${CODE_DIGITS}-digit code is on its way. Open the link, or type the code here.`}
              {` A code works for ${CODE_MINUTES} minutes.`}
            </p>
            <form onSubmit={submitCode} className="space-y-4" noValidate>
              <div>
                <label htmlFor="code" className={LABEL}>Code from the email</label>
                <input
                  id="code"
                  name="code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  enterKeyHint="go"
                  // Room for a pasted "1234 5678".
                  maxLength={CODE_DIGITS + 6}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  className={`${INPUT} tracking-widest`}
                  aria-describedby={error ? 'sign-in-error' : undefined}
                  autoFocus
                  required
                />
              </div>
              <button type="submit" disabled={isBusy} className={BUTTON}>
                {isBusy ? 'One moment…' : 'Sign in'}
              </button>
            </form>
            <div className="mt-2 flex flex-wrap justify-between gap-x-4">
              <button type="button" disabled={isBusy} onClick={() => void sendAgain()} className={TEXT_BUTTON}>
                Send a new code
              </button>
              <button type="button" disabled={isBusy} onClick={useAnotherEmail} className={TEXT_BUTTON}>
                Use another email
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
              Sign in by email. If your address is on the allowlist, a one-time
              link and code will arrive in your inbox.
            </p>
            <form onSubmit={submitEmail} className="space-y-4">
              <div>
                <label htmlFor="email" className={LABEL}>Email address</label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className={INPUT}
                  aria-describedby={error ? 'sign-in-error' : undefined}
                  placeholder="you@example.com"
                  autoComplete="email"
                  autoCapitalize="none"
                  enterKeyHint="send"
                  required
                />
              </div>
              <button type="submit" disabled={isBusy} className={BUTTON}>
                {isBusy ? 'Sending…' : 'Email me a link and code'}
              </button>
            </form>
          </>
        )}

        {notice && (
          <p role="status" className="mt-4 text-sm text-gray-700 dark:text-gray-300">{notice}</p>
        )}
        {error && (
          <p id="sign-in-error" role="alert" className="mt-4 text-sm text-red-700 dark:text-red-400">{error}</p>
        )}
      </div>
    </div>
  )
}
