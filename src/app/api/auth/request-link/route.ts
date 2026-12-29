import { after, NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createMagicLinkToken } from '@/lib/magic-link'
import {
  AUTH_ERROR_CODES,
  checkAuthSecretConfigured,
  checkEmailAllowed,
} from '@/lib/auth'
import { logValidationFailure } from '@/lib/logger'
import { createChallenge, removeOldSignInRows } from '@/lib/sign-in/challenge'
import { sendSignInEmail } from '@/lib/sign-in/email'
import { isWithinLimits } from '@/lib/sign-in/limits'
import { LINK_MINUTES } from '@/lib/sign-in/rules'
import { safePath } from '@/lib/sign-in/session'

const RequestLinkSchema = z.object({
  email: z.string().email().max(320),
  from: z.string().max(500).optional(),
})

const logError = (error: unknown) =>
  console.error(
    'auth-request-link: internal error',
    error instanceof Error ? error.message : String(error),
  )

// POST /api/auth/request-link - Email a sign-in link and code.
// The answer, and the work done before it, is the same for every address. Whether
// it is allowed only decides if an email goes out, after the answer was sent.
export async function POST(request: NextRequest) {
  try {
    const parsed = RequestLinkSchema.safeParse(await request.json().catch(() => ({})))
    if (!parsed.success) {
      logValidationFailure('/api/auth/request-link', parsed.error)
      return NextResponse.json(
        { success: false, error: 'Invalid input' },
        { status: 400 },
      )
    }

    const { email, from } = parsed.data

    // Check signing secret BEFORE the allowlist so misconfigured deployments
    // surface that error first instead of silently swallowing every login.
    const secretCheck = checkAuthSecretConfigured()
    if (!secretCheck.ok) {
      console.error(secretCheck.logMessage)
      return NextResponse.json(
        { success: false, error: secretCheck.userMessage, code: secretCheck.code },
        { status: 500 },
      )
    }

    // A missing allowlist is a deployment error, which every address gets to see.
    const allowlistCheck = checkEmailAllowed(email)
    if (!allowlistCheck.allowed && allowlistCheck.code === AUTH_ERROR_CODES.NO_ALLOWLIST) {
      console.error(allowlistCheck.logMessage)
      return NextResponse.json(
        {
          success: false,
          error: allowlistCheck.userMessage,
          code: allowlistCheck.code,
        },
        { status: 500 },
      )
    }

    if (!process.env.RESEND_API_KEY) {
      console.error('auth-request-link: RESEND_API_KEY not configured')
      return NextResponse.json(
        { success: false, error: 'Email not configured' },
        { status: 500 },
      )
    }

    if (!(await isWithinLimits('request', request, email))) {
      return NextResponse.json(
        { success: false, error: 'Too many sign-in emails were requested. Try again later.' },
        { status: 429 },
      )
    }

    const challenge = await createChallenge(email)

    const origin =
      process.env.APP_BASE_URL ||
      process.env.NEXTAUTH_URL ||
      `${request.nextUrl.protocol}//${request.nextUrl.host}`

    after(async () => {
      if (allowlistCheck.allowed) {
        const token = createMagicLinkToken({
          email,
          cid: challenge.id,
          from: safePath(from),
          exp: Math.floor(Date.now() / 1000) + LINK_MINUTES * 60,
        })
        const url = `${origin}/auth/verify?token=${encodeURIComponent(token)}`
        await sendSignInEmail({ to: email, url, code: challenge.code }).catch(logError)
      } else {
        console.info(allowlistCheck.logMessage)
      }
      await removeOldSignInRows().catch(logError)
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    logError(error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 },
    )
  }
}
