import { NextRequest } from 'next/server'
import { z } from 'zod'
import { StoreSection } from '@prisma/client'
import { accountId } from '@/lib/account-id'
import { auth } from '@/lib/auth'
import { readBody, resultResponse, serverError, unauthorized } from '@/lib/trips/http'
import { addItem } from '@/lib/trips/service'
import { readSentChange, SentChangeSchema } from '@/lib/trips/sent-change'

const AddItemSchema = z.object({
  name: z.string().min(1).max(200),
  quantity: z.number().positive().nullable().optional(),
  unit: z.string().max(40).nullable().optional(),
  section: z.nativeEnum(StoreSection).optional(),
  sent: SentChangeSchema.optional(),
})

// POST /api/trips/[id]/items - Add an item by hand to the active trip's list
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    const body = await readBody(request, AddItemSchema, '/api/trips/[id]/items')
    if (body.response) return body.response

    const { sent: received, ...item } = body.data
    const sent = readSentChange(received, accountId(session))
    if (sent === null) return unauthorized()
    return resultResponse(await addItem(session.user.householdId, id, item, sent), 201)
  } catch (error) {
    return serverError('/api/trips/[id]/items', error)
  }
}
