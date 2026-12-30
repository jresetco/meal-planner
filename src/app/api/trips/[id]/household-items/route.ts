import { NextRequest } from 'next/server'
import { StoreSection } from '@prisma/client'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { createAiHelpers, readBody, serverError, tripResponse, unauthorized } from '@/lib/trips/http'
import { setHouseholdItem } from '@/lib/trips/service'

const ROUTE = '/api/trips/[id]/household-items'

const HouseholdItemSchema = z.object({
  name: z.string().trim().min(1).max(500),
  inPantry: z.boolean().optional(),
  isRecurring: z.boolean().optional(),
  section: z.enum(StoreSection).optional(),
})

// PATCH /api/trips/[id]/household-items - Save an ingredient as a pantry staple or recurring buy, or take that back
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    const body = await readBody(request, HouseholdItemSchema, ROUTE)
    if (body.response) return body.response

    const ai = createAiHelpers()
    return tripResponse(await setHouseholdItem(session.user.householdId, id, body.data, ai), ai)
  } catch (error) {
    return serverError(ROUTE, error)
  }
}
