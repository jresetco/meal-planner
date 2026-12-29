import { NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { readBody, resultResponse, serverError, unauthorized } from '@/lib/trips/http'
import { deleteSimpleMeal, SimpleMealSchema, updateSimpleMeal } from '@/lib/trips/service'

// `.partial()` alone would still apply the default servings and overwrite the saved value.
const UpdateSimpleMealSchema = SimpleMealSchema.partial().extend({
  servings: z.number().int().min(1).max(100).optional(),
})

// PATCH /api/simple-meals/[id] - Change a saved simple meal
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    const body = await readBody(request, UpdateSimpleMealSchema, '/api/simple-meals/[id]')
    if (body.response) return body.response

    return resultResponse(await updateSimpleMeal(session.user.householdId, id, body.data))
  } catch (error) {
    return serverError('/api/simple-meals/[id]', error)
  }
}

// DELETE /api/simple-meals/[id] - Remove a saved simple meal
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    return resultResponse(await deleteSimpleMeal(session.user.householdId, id))
  } catch (error) {
    return serverError('/api/simple-meals/[id]', error)
  }
}
