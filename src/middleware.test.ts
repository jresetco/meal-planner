import { NextRequest } from 'next/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { middleware } from './middleware'

const ask = (path: string) => middleware(new NextRequest(new URL(path, 'http://localhost:3000')))

afterEach(() => vi.unstubAllEnvs())

describe('files outside the sign-in', () => {
  it('is served without a session, because a browser takes no worker from behind a redirect', async () => {
    const response = await ask('/sw.js')
    expect(response.headers.get('x-middleware-next')).toBe('1')
  })

  it('is the file that removes the worker while it is switched off', async () => {
    vi.stubEnv('OFFLINE_WORKER', 'off')
    const response = await ask('/sw.js')
    expect(response.headers.get('x-middleware-rewrite')).toBe('http://localhost:3000/sw-off.js')
  })

  it.each(['/icon.svg', '/apple-icon.png'])('%s is served without a session', async path => {
    const response = await ask(path)
    expect(response.headers.get('x-middleware-next')).toBe('1')
  })

  it('leaves the pages behind the sign-in', async () => {
    const response = await ask('/trips/some-trip')
    expect(response.headers.get('location')).toContain('/auth/login')
  })
})
