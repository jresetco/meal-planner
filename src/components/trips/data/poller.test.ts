import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPoller, POLL_MS, type PollOutcome } from './poller'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const setup = (outcome: PollOutcome = 'ok') => {
  const poll = vi.fn(async (): Promise<PollOutcome> => outcome)
  const onProblem = vi.fn()
  return { poll, onProblem, poller: createPoller(poll, onProblem) }
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('createPoller', () => {
  it('asks every four seconds until it is stopped', async () => {
    const { poll, poller } = setup()
    poller.start()
    await wait(POLL_MS - 1)
    expect(poll).not.toHaveBeenCalled()
    await wait(1)
    expect(poll).toHaveBeenCalledTimes(1)
    await wait(2 * POLL_MS)
    expect(poll).toHaveBeenCalledTimes(3)
    poller.stop()
    await wait(10 * POLL_MS)
    expect(poll).toHaveBeenCalledTimes(3)
  })

  it('tells of the first failure when the device says as well that it has no connection', async () => {
    const onProblem = vi.fn()
    const poller = createPoller(async () => 'failed', onProblem, () => true)
    poller.start(0)
    await wait(0)
    expect(onProblem).toHaveBeenCalledExactlyOnceWith('unreachable')
    poller.stop()
  })

  it('asks at once on request, without a second timer', async () => {
    const { poll, poller } = setup()
    poller.start()
    await wait(1_000)
    poller.now()
    await wait(0)
    expect(poll).toHaveBeenCalledTimes(1)
    await wait(POLL_MS)
    expect(poll).toHaveBeenCalledTimes(2)
  })

  it('waits longer after each failure, up to a minute, and recovers', async () => {
    const { poll, onProblem, poller } = setup('failed')
    poller.start(0)
    await wait(0)
    expect(onProblem).not.toHaveBeenCalled()
    for (const pause of [8_000, 16_000, 32_000, 60_000, 60_000]) {
      const calls = poll.mock.calls.length
      await wait(pause - 1)
      expect(poll).toHaveBeenCalledTimes(calls)
      await wait(1)
      expect(poll).toHaveBeenCalledTimes(calls + 1)
      expect(onProblem).toHaveBeenLastCalledWith('unreachable')
    }
    poll.mockResolvedValue('ok')
    poller.now()
    await wait(0)
    expect(onProblem).toHaveBeenLastCalledWith(null)
    const calls = poll.mock.calls.length
    await wait(POLL_MS)
    expect(poll).toHaveBeenCalledTimes(calls + 1)
  })

  it('asks again soon after a change of our own got in the way', async () => {
    const { poll, poller } = setup('busy')
    poller.start(0)
    await wait(1_000)
    expect(poll).toHaveBeenCalledTimes(2)
  })

  it('stops when the session ended, until asked to go on', async () => {
    const { poll, onProblem, poller } = setup('signed_out')
    poller.start(0)
    await wait(100 * POLL_MS)
    expect(poll).toHaveBeenCalledTimes(1)
    expect(onProblem).toHaveBeenCalledExactlyOnceWith('signed_out')
    poller.now()
    await wait(0)
    expect(poll).toHaveBeenCalledTimes(2)
  })

  it('gives up on an answer that takes too long, and drops one that comes after a stop', async () => {
    const poll = vi.fn((signal: AbortSignal) => new Promise<PollOutcome>(resolve => {
      signal.addEventListener('abort', () => resolve('failed'))
    }))
    const poller = createPoller(poll)
    poller.start(0)
    await wait(10_000 + 8_000)
    expect(poll).toHaveBeenCalledTimes(2)
    poller.stop()
    expect(poll.mock.calls[1][0].aborted).toBe(true)
    await wait(100_000)
    expect(poll).toHaveBeenCalledTimes(2)
  })
})
