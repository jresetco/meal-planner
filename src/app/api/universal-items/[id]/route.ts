import { NextRequest } from 'next/server'
import { z } from 'zod'
import { StoreSection } from '@prisma/client'
import { auth } from '@/lib/auth'
import { readBody, resultResponse, serverError, unauthorized } from '@/lib/trips/http'
import { deleteUniversalItem, updateUniversalItem } from '@/lib/trips/service'

const UpdateUniversalItemSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  quantity: z.number().positive().nullable().optional(),
  unit: z.string().max(40).nullable().optional(),
  section: z.nativeEnum(StoreSection).optional(),
  isBought: z.boolean().optional(),
})

// PATCH /api/universal-items/[id] - Change an item or mark it bought
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    const body = await readBody(request, UpdateUniversalItemSchema, '/api/universal-items/[id]')
    if (body.response) return body.response

    return resultResponse(await updateUniversalItem(session.user.householdId, id, body.data))
  } catch (error) {
    return serverError('/api/universal-items/[id]', error)
  }
}

// DELETE /api/universal-items/[id] - Remove a universal item
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const { id } = await params
    return resultResponse(await deleteUniversalItem(session.user.householdId, id))
  } catch (error) {
    return serverError('/api/universal-items/[id]', error)
  }
}
