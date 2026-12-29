import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import prisma from '@/lib/db'
import * as recurring from '../settings/recurring-grocery/route'
import * as recurringItem from '../settings/recurring-grocery/[id]/route'
import * as staples from '../settings/staples/route'

vi.mock('@/lib/auth', () => ({
  auth: vi.fn(async () => ({ user: { id: 'u1', householdId: 'h1' } })),
}))
vi.mock('@/lib/db', () => ({
  default: {
    recurringGroceryItem: { upsert: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    pantryStaple: { upsert: vi.fn() },
  },
}))

const request = (body: object) =>
  new NextRequest('http://localhost/api', { method: 'POST', body: JSON.stringify(body) })
const context = { params: Promise.resolve({ id: 'g1' }) }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(prisma.recurringGroceryItem.upsert).mockResolvedValue({ id: 'g1' } as never)
  vi.mocked(prisma.recurringGroceryItem.findFirst).mockResolvedValue({ id: 'g1' } as never)
  vi.mocked(prisma.recurringGroceryItem.update).mockResolvedValue({ id: 'g1' } as never)
  vi.mocked(prisma.pantryStaple.upsert).mockResolvedValue({ id: 's1' } as never)
})

describe('recurring buys defaultTicked', () => {
  it('is saved when sent', async () => {
    expect((await recurring.POST(request({ name: 'Milk', defaultTicked: false }))).status).toBe(201)
    const [args] = vi.mocked(prisma.recurringGroceryItem.upsert).mock.calls[0]
    expect(args.create.defaultTicked).toBe(false)
    expect(args.update.defaultTicked).toBe(false)

    await recurringItem.PATCH(request({ defaultTicked: false }), context)
    expect(vi.mocked(prisma.recurringGroceryItem.update).mock.calls[0][0].data.defaultTicked).toBe(false)
  })

  it('is left alone when omitted', async () => {
    expect((await recurring.POST(request({ name: 'Milk' }))).status).toBe(201)
    const [args] = vi.mocked(prisma.recurringGroceryItem.upsert).mock.calls[0]
    expect(args.create.defaultTicked).toBeUndefined()
    expect(args.update.defaultTicked).toBeUndefined()

    expect((await recurringItem.PATCH(request({}), context)).status).toBe(200)
    expect(vi.mocked(prisma.recurringGroceryItem.update).mock.calls[0][0].data.defaultTicked).toBeUndefined()
  })
})

describe('staple mode', () => {
  it('is saved when sent', async () => {
    const response = await staples.POST(request({ ingredientName: 'Cumin', mode: 'CHECK_FIRST' }))
    expect(response.status).toBe(201)
    const [args] = vi.mocked(prisma.pantryStaple.upsert).mock.calls[0]
    expect(args.create.mode).toBe('CHECK_FIRST')
    expect(args.update.mode).toBe('CHECK_FIRST')
  })

  it('is left alone when omitted', async () => {
    expect((await staples.POST(request({ ingredientName: 'Cumin' }))).status).toBe(201)
    const [args] = vi.mocked(prisma.pantryStaple.upsert).mock.calls[0]
    expect(args.create.mode).toBeUndefined()
    expect(args.update.mode).toBeUndefined()
  })
})
