import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { logValidationFailure } from '@/lib/logger'
import { invalidInput, serverError, unauthorized } from '@/lib/trips/http'
import { getActiveTripSnapshot } from '@/lib/trips/service'

const SinceSchema = z.iso.datetime().transform(value => new Date(value)).optional()

// GET /api/trips/active?since=<version> - Snapshot of the active trip for polling
export async function GET(request: NextRequest) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const since = SinceSchema.safeParse(new URL(request.url).searchParams.get('since') ?? undefined)
    if (!since.success) {
      logValidationFailure('/api/trips/active', since.error)
      return invalidInput()
    }
    return NextResponse.json(await getActiveTripSnapshot(session.user.householdId, since.data))
  } catch (error) {
    return serverError('/api/trips/active', error)
  }
}
