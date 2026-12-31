import { NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import {
  createAiHelpers, FinishIdSchema, LeftoversSchema, readBody, serverError, tripResponse, unauthorized,
} from '@/lib/trips/http'
import { buildTrip } from '@/lib/trips/service'

const BuildTripSchema = z.object({
  recurringItemIds: z.array(z.string().min(1).max(100)).max(500).optional(),
  confirmFinishActive: z.boolean().optional(),
  // The same with a choice for each unbought item of that trip.
  finishActive: z.strictObject({
    tripId: z.string().min(1).max(100), leftovers: LeftoversSchema, finishId: FinishIdSchema,
  }).optional(),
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

    const { householdId, id: userId } = session.user
    const { finishActive, ...options } = body.data
    const input = { ...options, ...(finishActive && { finishActive: { ...finishActive, userId } }) }
    const ai = createAiHelpers()
    return tripResponse(await buildTrip(householdId, id, input, ai), ai)
  } catch (error) {
    return serverError('/api/trips/[id]/build', error)
  }
}
