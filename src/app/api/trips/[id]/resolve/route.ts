import { NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { createAiHelpers, serverError, tripResponse, unauthorized } from '@/lib/trips/http'
import { resolveOpenLines } from '@/lib/trips/service'

// POST /api/trips/[id]/resolve - Try again to match the open lines
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    const ai = createAiHelpers()
    return tripResponse(await resolveOpenLines(session.user.householdId, id, ai), ai)
  } catch (error) {
    return serverError('/api/trips/[id]/resolve', error)
  }
}
