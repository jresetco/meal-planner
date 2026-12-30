import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { readBody, serverError, unauthorized } from '@/lib/trips/http'
import { readTypedIngredient } from '@/lib/trips/typed-ingredients'

const ROUTE = '/api/trips/read-ingredients'

const LinesSchema = z.object({ lines: z.array(z.string().max(500)).min(1).max(100) })

// POST /api/trips/read-ingredients - Names and amounts of typed lines, one entry per line, null for none. Saves nothing.
export async function POST(request: NextRequest) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const body = await readBody(request, LinesSchema, ROUTE)
    if (body.response) return body.response
    return NextResponse.json(body.data.lines.map(readTypedIngredient))
  } catch (error) {
    return serverError(ROUTE, error)
  }
}
