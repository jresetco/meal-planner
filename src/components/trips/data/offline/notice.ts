/** What the screens say about the connection. A pure function. */
import type { PollProblem } from '../poller'
import type { OutboxState } from './outbox'

export interface Notice {
  text: string
  tone: 'warn' | 'ok'
  /** Signing in again is what helps. */
  asksToSignIn?: boolean
}

export const changeCount = (count: number) => `${count} ${count === 1 ? 'change' : 'changes'}`

/** Null while there is nothing to say. */
export function noticeFor({ problem, isOffline, outbox, worksOffline, isPhone }: {
  /** Of the poll for what others change. */
  problem: PollProblem | null
  isOffline: boolean
  outbox: Pick<OutboxState, 'unsent' | 'problem' | 'justSent' | 'isDurable'>
  /** Whether what is on the screen can be changed without a connection. */
  worksOffline: boolean
  isPhone: boolean
}): Notice | null {
  const { unsent, justSent, isDurable } = outbox
  const waiting = `${changeCount(unsent)} ${isDurable
    ? `saved on this ${isPhone ? 'phone' : 'device'}.`
    : 'not sent yet. Keep this page open.'}`

  if (problem === 'signed_out' || outbox.problem?.reason === 'unauthorized') {
    return { text: `You are signed out.${unsent > 0 ? ` ${waiting}` : ''}`, tone: 'warn', asksToSignIn: true }
  }
  if (justSent > 0 && unsent === 0) return { text: `Back online. ${changeCount(justSent)} sent.`, tone: 'ok' }
  if (outbox.problem?.reason === 'server') return { text: `The server has a problem. ${waiting}`, tone: 'warn' }
  if (!isOffline && problem === null && outbox.problem === null) return null
  if (unsent > 0) return { text: `Offline. ${waiting}`, tone: 'warn' }
  return {
    text: worksOffline ? 'Offline. You can still change the items on this list.' : 'Offline. This page may be out of date.',
    tone: 'warn',
  }
}
