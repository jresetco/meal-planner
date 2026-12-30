import { NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { createAiHelpers, readBody, serverError, tripResponse, unauthorized } from '@/lib/trips/http'
import { LineMealSchema, removeLine, updateLine } from '@/lib/trips/service'

const ROUTE = '/api/trips/[id]/recipes/[tripRecipeId]'

const ExtraSchema = z.string().trim().min(1).max(500)

const UpdateLineSchema = z.object({
  outcome: z.enum(['RECIPE', 'SIMPLE_MEAL', 'LINK']).optional(),
  recipeId: z.string().min(1).max(100).optional(),
  simpleMealId: z.string().min(1).max(100).optional(),
  simpleMeal: LineMealSchema.optional(),
  saveSimpleMeal: z.boolean().optional(),
  excludedIngredients: z.array(z.string().min(1).max(500)).max(200).optional(),
  addExtra: z.union([ExtraSchema, z.array(ExtraSchema).min(1).max(100)]).optional(),
  removeExtra: z.string().min(1).max(500).optional(),
  servings: z.number().int().min(1).max(100).nullable().optional(),
  sourceUrl: z.url({ protocol: /^https?$/ }).max(2000).nullable().optional(),
})

// PATCH /api/trips/[id]/recipes/[tripRecipeId] - Switch or pick what a line is, edit its meal, servings or source
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; tripRecipeId: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id, tripRecipeId } = await params
    const body = await readBody(request, UpdateLineSchema, ROUTE)
    if (body.response) return body.response

    const { householdId } = session.user
    const ai = createAiHelpers()
    return tripResponse(await updateLine(householdId, id, tripRecipeId, body.data, ai), ai)
  } catch (error) {
    return serverError(ROUTE, error)
  }
}

// DELETE /api/trips/[id]/recipes/[tripRecipeId] - Remove a line
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; tripRecipeId: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id, tripRecipeId } = await params
    const ai = createAiHelpers()
    return tripResponse(await removeLine(session.user.householdId, id, tripRecipeId, ai), ai)
  } catch (error) {
    return serverError(ROUTE, error)
  }
}
