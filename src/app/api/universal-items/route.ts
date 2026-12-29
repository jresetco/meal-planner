import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { StoreSection } from '@prisma/client'
import { auth } from '@/lib/auth'
import { readBody, resultResponse, serverError, unauthorized } from '@/lib/trips/http'
import { createUniversalItem, listUniversalItems } from '@/lib/trips/service'

const CreateUniversalItemSchema = z.object({
  name: z.string().min(1).max(200),
  quantity: z.number().positive().nullable().optional(),
  unit: z.string().max(40).nullable().optional(),
  section: z.nativeEnum(StoreSection).optional(),
})

// GET /api/universal-items?includeBought=true - Unbought items, or all of them
export async function GET(request: NextRequest) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const includeBought = new URL(request.url).searchParams.get('includeBought') === 'true'
    return NextResponse.json(await listUniversalItems(session.user.householdId, { includeBought }))
  } catch (error) {
    return serverError('/api/universal-items', error)
  }
}

// POST /api/universal-items - Add a universal item
export async function POST(request: NextRequest) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const body = await readBody(request, CreateUniversalItemSchema, '/api/universal-items')
    if (body.response) return body.response

    return resultResponse(await createUniversalItem(session.user.householdId, body.data), 201)
  } catch (error) {
    return serverError('/api/universal-items', error)
  }
}
