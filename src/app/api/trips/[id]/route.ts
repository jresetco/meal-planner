import { NextRequest } from 'next/server'
import { StoreSection } from '@prisma/client'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { FinishIdSchema, LeftoversSchema, readBody, resultResponse, serverError, unauthorized } from '@/lib/trips/http'
import { discardEdits, finishTrip, getTrip, reopenTrip, updateTrip } from '@/lib/trips/service'

const TripDate = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .transform(value => new Date(value))

// Either an action on its own, or changes to the trip's details.
const PatchTripSchema = z.union([
  z.strictObject({ action: z.literal('finish'), leftovers: LeftoversSchema, finishId: FinishIdSchema }),
  z.strictObject({ action: z.enum(['finish', 'reopen', 'discard_edits']) }),
  z.strictObject({
    label: z.string().max(200).nullable().optional(),
    startDate: TripDate.nullable().optional(),
    endDate: TripDate.nullable().optional(),
    pinToPaprika: z.boolean().optional(),
    recurringItemIds: z.array(z.string().min(1).max(100)).max(500).optional(),
    // Changes to pasted items that belong to no meal; the others stay as they are.
    looseItems: z.array(z.strictObject({
      id: z.string().min(1).max(100),
      disposition: z.enum(['RECURRING', 'UNIVERSAL', 'TRIP_ONLY']).optional(),
      name: z.string().trim().min(1).max(500).optional(),
      section: z.enum(StoreSection).optional(),
      remove: z.literal(true).optional(),
    })).max(500).optional(),
  }),
])

// GET /api/trips/[id] - Trip detail
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    return resultResponse(await getTrip(session.user.householdId, id))
  } catch (error) {
    return serverError('/api/trips/[id]', error)
  }
}

// PATCH /api/trips/[id] - Change details, finish, reopen, or put a review back to how it began
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    const body = await readBody(request, PatchTripSchema, '/api/trips/[id]')
    if (body.response) return body.response

    const { householdId, id: userId } = session.user
    if (!('action' in body.data)) return resultResponse(await updateTrip(householdId, id, body.data))
    if ('leftovers' in body.data) {
      const { leftovers, finishId } = body.data
      return resultResponse(await finishTrip(householdId, id, { leftovers, userId, finishId }))
    }

    const act = { finish: finishTrip, reopen: reopenTrip, discard_edits: discardEdits }[body.data.action]
    return resultResponse(await act(householdId, id))
  } catch (error) {
    return serverError('/api/trips/[id]', error)
  }
}
