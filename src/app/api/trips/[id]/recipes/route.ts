import { NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { createAiHelpers, readBody, serverError, tripResponse, unauthorized } from '@/lib/trips/http'
import { addLines } from '@/lib/trips/service'

const AddLinesSchema = z.object({
  text: z.string().min(1).max(10_000),
})

// POST /api/trips/[id]/recipes - Add pasted lines to a trip
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    const body = await readBody(request, AddLinesSchema, '/api/trips/[id]/recipes')
    if (body.response) return body.response

    const ai = createAiHelpers()
    return tripResponse(await addLines(session.user.householdId, id, body.data.text, ai), ai, 201)
  } catch (error) {
    return serverError('/api/trips/[id]/recipes', error)
  }
}
