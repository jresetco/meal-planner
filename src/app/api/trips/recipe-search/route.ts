import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { logValidationFailure } from '@/lib/logger'
import { invalidInput, serverError, unauthorized } from '@/lib/trips/http'
import { searchRecipes } from '@/lib/trips/service'

const SearchSchema = z.object({
  q: z.string().max(200).default(''),
  limit: z.coerce.number().int().min(1).max(25).optional(),
})

// GET /api/trips/recipe-search?q=<words>&limit=<1-25> - Recipes to pick for a trip line
export async function GET(request: NextRequest) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { searchParams } = new URL(request.url)
    const parsed = SearchSchema.safeParse({
      q: searchParams.get('q') ?? undefined,
      limit: searchParams.get('limit') ?? undefined,
    })
    if (!parsed.success) {
      logValidationFailure('/api/trips/recipe-search', parsed.error)
      return invalidInput()
    }
    return NextResponse.json(await searchRecipes(session.user.householdId, parsed.data.q, parsed.data.limit))
  } catch (error) {
    return serverError('/api/trips/recipe-search', error)
  }
}
