import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { StoreSection } from '@prisma/client'
import { auth } from '@/lib/auth'
import { readBody, resultResponse, serverError, unauthorized } from '@/lib/trips/http'
import { getSectionOrder, setSectionOrder } from '@/lib/trips/service'

const SectionOrderSchema = z.object({
  sections: z.array(z.nativeEnum(StoreSection)).max(100),
})

// GET /api/settings/section-order - Every store section in display order
export async function GET() {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    return NextResponse.json(await getSectionOrder(session.user.householdId))
  } catch (error) {
    return serverError('/api/settings/section-order', error)
  }
}

// PUT /api/settings/section-order - Save the household's section order
export async function PUT(request: NextRequest) {
  const session = await auth()

  if (!session?.user?.householdId) return unauthorized()

  try {
    const body = await readBody(request, SectionOrderSchema, '/api/settings/section-order')
    if (body.response) return body.response

    return resultResponse(await setSectionOrder(session.user.householdId, body.data.sections))
  } catch (error) {
    return serverError('/api/settings/section-order', error)
  }
}
