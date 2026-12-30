import { NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { createAiHelpers, readBody, serverError, tripResponse, unauthorized } from '@/lib/trips/http'
import { mergeItems } from '@/lib/trips/service'

const ROUTE = '/api/trips/[id]/merges'

const Id = z.string().min(1).max(100)
const MergeSchema = z.object({
  itemId: Id,
  intoItemId: Id.optional(),
  staple: z.string().trim().min(1).max(500).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  isAlways: z.boolean().optional(),
  keepApart: z.boolean().optional(),
  source: z.enum(['HAND', 'QUESTION']).optional(),
})

// POST /api/trips/[id]/merges - Merge two items of the list, or remember that they are two things
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    const body = await readBody(request, MergeSchema, ROUTE)
    if (body.response) return body.response

    const ai = createAiHelpers()
    return tripResponse(await mergeItems(session.user.householdId, id, body.data, ai), ai)
  } catch (error) {
    return serverError(ROUTE, error)
  }
}
