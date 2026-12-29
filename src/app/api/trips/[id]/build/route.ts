import { NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { createAiHelpers, readBody, serverError, tripResponse, unauthorized } from '@/lib/trips/http'
import { buildTrip } from '@/lib/trips/service'

const BuildTripSchema = z.object({
  recurringItemIds: z.array(z.string().min(1).max(100)).max(500).optional(),
  confirmFinishActive: z.boolean().optional(),
})

// POST /api/trips/[id]/build - Turn the trip under review into the active trip
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    const body = await readBody(request, BuildTripSchema, '/api/trips/[id]/build')
    if (body.response) return body.response

    const ai = createAiHelpers()
    return tripResponse(await buildTrip(session.user.householdId, id, body.data, ai), ai)
  } catch (error) {
    return serverError('/api/trips/[id]/build', error)
  }
}
