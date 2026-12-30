import { NextRequest } from 'next/server'
import { z } from 'zod'
import { StoreSection } from '@prisma/client'
import { accountId } from '@/lib/account-id'
import { auth } from '@/lib/auth'
import { readBody, resultResponse, serverError, unauthorized } from '@/lib/trips/http'
import { readSentChange, SentChangeSchema } from '@/lib/trips/sent-change'
import { removeItem, updateItem } from '@/lib/trips/service'

const ROUTE = '/api/trips/[id]/items/[itemId]'

const UpdateItemSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  quantity: z.number().positive().nullable().optional(),
  unit: z.string().max(40).nullable().optional(),
  section: z.nativeEnum(StoreSection).optional(),
  isChecked: z.boolean().optional(),
  stockCheck: z.enum(['HAVE', 'NEED']).optional(),
  isHidden: z.boolean().optional(),
  alwaysHide: z.boolean().optional(),
  keepUntilBought: z.literal(true).optional(),
  sent: SentChangeSchema.optional(),
})

// PATCH /api/trips/[id]/items/[itemId] - Change an item on the active trip's list
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id, itemId } = await params
    const body = await readBody(request, UpdateItemSchema, ROUTE)
    if (body.response) return body.response

    const { householdId, id: userId } = session.user
    const { sent: received, ...change } = body.data
    const sent = readSentChange(received, accountId(session))
    if (sent === null) return unauthorized()
    return resultResponse(await updateItem(householdId, id, itemId, change, userId, sent))
  } catch (error) {
    return serverError(ROUTE, error)
  }
}

// DELETE /api/trips/[id]/items/[itemId] - Take an item off the list
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id, itemId } = await params
    return resultResponse(await removeItem(session.user.householdId, id, itemId))
  } catch (error) {
    return serverError(ROUTE, error)
  }
}
