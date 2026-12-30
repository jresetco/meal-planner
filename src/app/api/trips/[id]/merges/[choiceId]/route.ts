import { NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { createAiHelpers, serverError, tripResponse, unauthorized } from '@/lib/trips/http'
import { undoMerge } from '@/lib/trips/service'

// DELETE /api/trips/[id]/merges/[choiceId] - Take back a merge or a "keep apart"
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; choiceId: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id, choiceId } = await params
    const ai = createAiHelpers()
    return tripResponse(await undoMerge(session.user.householdId, id, choiceId, ai), ai)
  } catch (error) {
    return serverError('/api/trips/[id]/merges/[choiceId]', error)
  }
}
