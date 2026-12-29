import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { checkAuthSecretConfigured, checkEmailAllowed } from '@/lib/auth'
import { logValidationFailure } from '@/lib/logger'
import { redeemCode } from '@/lib/sign-in/challenge'
import { isWithinLimits } from '@/lib/sign-in/limits'
import { CODE_DIGITS } from '@/lib/sign-in/rules'
import { signedInResponse } from '@/lib/sign-in/session'

const VerifyCodeSchema = z.object({
  email: z.string().email().max(320),
  code: z.string().length(CODE_DIGITS).regex(/^\d+$/),
  from: z.string().max(500).optional(),
})

// The same answer for every reason, so that it tells nothing about the address or the code.
const refused = () =>
  NextResponse.json(
    { success: false, error: 'That code is wrong or no longer valid. Check it, or send a new one.' },
    { status: 401 },
  )

// POST /api/auth/verify-code - Sign in with the code from the email
export async function POST(request: NextRequest) {
  try {
    const parsed = VerifyCodeSchema.safeParse(await request.json().catch(() => ({})))
    if (!parsed.success) {
      logValidationFailure('/api/auth/verify-code', parsed.error)
      return NextResponse.json({ success: false, error: 'Invalid input' }, { status: 400 })
    }
    const { email, code, from } = parsed.data

    const secretCheck = checkAuthSecretConfigured()
    if (!secretCheck.ok) {
      console.error(secretCheck.logMessage)
      return NextResponse.json(
        { success: false, error: secretCheck.userMessage, code: secretCheck.code },
        { status: 500 },
      )
    }

    if (!(await isWithinLimits('attempt', request, email))) {
      return NextResponse.json(
        { success: false, error: 'Too many tries. Use the link in the email, or try again later.' },
        { status: 429 },
      )
    }

    if (!(await redeemCode(email, code))) return refused()

    // Codes for other addresses are never sent, but the allowlist may have changed since.
    const allowlistCheck = checkEmailAllowed(email)
    if (!allowlistCheck.allowed) {
      console.error(allowlistCheck.logMessage)
      return refused()
    }

    return await signedInResponse(email, from)
  } catch (error) {
    console.error(
      'auth-verify-code: internal error',
      error instanceof Error ? error.message : String(error),
    )
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 },
    )
  }
}
