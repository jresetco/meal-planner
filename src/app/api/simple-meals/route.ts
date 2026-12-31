import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { readBody, resultResponse, serverError, unauthorized } from '@/lib/trips/http'
import { createSimpleMeal, listSimpleMeals, SimpleMealSchema } from '@/lib/trips/service'

// GET /api/simple-meals - Saved simple meals
export async function GET() {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    return NextResponse.json(await listSimpleMeals(session.user.householdId))
  } catch (error) {
    return serverError('/api/simple-meals', error)
  }
}

// POST /api/simple-meals - Save a simple meal
export async function POST(request: NextRequest) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const body = await readBody(request, SimpleMealSchema, '/api/simple-meals')
    if (body.response) return body.response

    return resultResponse(await createSimpleMeal(session.user.householdId, body.data), 201)
  } catch (error) {
    return serverError('/api/simple-meals', error)
  }
}
