import { describe, expect, it } from 'vitest'
import type { ApiFailure } from '../request'
import { noticeFor } from './notice'

type Input = Parameters<typeof noticeFor>[0]
const failure = (reason: 'server' | 'unauthorized'): ApiFailure => ({ ok: false, reason, message: reason })
const say = ({ outbox, ...input }: Partial<Omit<Input, 'outbox'>> & { outbox?: Partial<Input['outbox']> } = {}) =>
  noticeFor({
    problem: null, isOffline: false, worksOffline: true, isPhone: true,
    ...input, outbox: { unsent: 0, problem: null, justSent: 0, isDurable: true, ...outbox },
  })

describe('noticeFor', () => {
  it('is quiet with a connection, also while a change is on its way', () => {
    expect(say()).toBeNull()
    expect(say({ outbox: { unsent: 2 } })).toBeNull()
  })

  it('counts what waits without a connection', () => {
    expect(say({ isOffline: true, outbox: { unsent: 3 } })?.text).toBe('Offline. 3 changes saved on this phone.')
    expect(say({ problem: 'unreachable', isPhone: false, outbox: { unsent: 1 } })?.text)
      .toBe('Offline. 1 change saved on this device.')
    expect(say({ isOffline: true })?.text).toBe('Offline. You can still change the items on this list.')
    expect(say({ isOffline: true, worksOffline: false })?.text).toBe('Offline. This page may be out of date.')
  })

  it('warns when closing the page would lose changes', () => {
    expect(say({ isOffline: true, outbox: { unsent: 2, isDurable: false } })?.text)
      .toBe('Offline. 2 changes not sent yet. Keep this page open.')
  })

  it('tells a failing server from a missing connection', () => {
    expect(say({ isOffline: true, outbox: { unsent: 1, problem: failure('server') } })?.text)
      .toBe('The server has a problem. 1 change saved on this phone.')
  })

  it('says for a moment what was sent, unless there is more', () => {
    expect(say({ outbox: { justSent: 3 } })).toEqual({ text: 'Back online. 3 changes sent.', tone: 'ok' })
    expect(say({ isOffline: true, outbox: { justSent: 3, unsent: 1 } })?.text).toBe('Offline. 1 change saved on this phone.')
  })

  it('asks to sign in, whoever finds out first', () => {
    expect(say({ problem: 'signed_out' })).toEqual({ text: 'You are signed out.', tone: 'warn', asksToSignIn: true })
    expect(say({ isOffline: true, outbox: { unsent: 2, problem: failure('unauthorized') } })).toMatchObject({
      text: 'You are signed out. 2 changes saved on this phone.', asksToSignIn: true,
    })
  })
})
