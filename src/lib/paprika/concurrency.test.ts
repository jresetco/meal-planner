import { describe, expect, it } from 'vitest'
import { mapWithConcurrency } from './concurrency'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('mapWithConcurrency', () => {
  it('keeps input order', async () => {
    const out = await mapWithConcurrency([30, 5, 20, 1], 2, async (ms, i) => {
      await sleep(ms)
      return i
    })
    expect(out).toEqual([0, 1, 2, 3])
  })

  it('never exceeds the concurrency limit', async () => {
    let inFlight = 0
    let peak = 0
    await mapWithConcurrency(Array.from({ length: 20 }, (_, i) => i), 4, async () => {
      inFlight++
      peak = Math.max(peak, inFlight)
      await sleep(2)
      inFlight--
    })
    expect(peak).toBe(4)
  })

  it('does not let one slow item stall the other workers', async () => {
    const start = Date.now()
    // Fixed batches of 2 take ~100 + 4*10 = 140ms; a pool takes ~max(100, 9*10) = 100ms.
    await mapWithConcurrency([100, 10, 10, 10, 10, 10, 10, 10, 10, 10], 2, (ms) => sleep(ms))
    expect(Date.now() - start).toBeLessThan(125)
  })

  it('handles an empty list', async () => {
    expect(await mapWithConcurrency([], 8, async () => 1)).toEqual([])
  })
})
