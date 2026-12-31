import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { createAiHelpers, readBody, serverError, tripResponse, unauthorized } from '@/lib/trips/http'
import { createReviewTrip, listTrips } from '@/lib/trips/service'

const TripDate = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .transform(value => new Date(value))

const CreateTripSchema = z.object({
  text: z.string().max(10_000),
  label: z.string().max(200).nullable().optional(),
  startDate: TripDate.nullable().optional(),
  endDate: TripDate.nullable().optional(),
  pinToPaprika: z.boolean().optional(),
})

// GET /api/trips - The active trip, the trip under review, and history
export async function GET() {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    return NextResponse.json(await listTrips(session.user.householdId))
  } catch (error) {
    return serverError('/api/trips', error)
  }
}

// POST /api/trips - Create the trip under review from pasted text
export async function POST(request: NextRequest) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const body = await readBody(request, CreateTripSchema, '/api/trips')
    if (body.response) return body.response

    const ai = createAiHelpers()
    return tripResponse(await createReviewTrip(session.user.householdId, body.data, ai), ai, 201)
  } catch (error) {
    return serverError('/api/trips', error)
  }
}
