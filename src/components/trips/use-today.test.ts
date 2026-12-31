import { afterEach, expect, it, vi } from 'vitest'
import { localDay } from './use-today'

afterEach(() => vi.unstubAllEnvs())

it.each([
  ['Pacific/Auckland', '2027-01-01'],
  ['America/Los_Angeles', '2026-12-31'],
])('gives the day in %s', (zone, day) => {
  vi.stubEnv('TZ', zone)
  expect(localDay(new Date('2026-12-31T20:00:00Z'))).toBe(day)
})
