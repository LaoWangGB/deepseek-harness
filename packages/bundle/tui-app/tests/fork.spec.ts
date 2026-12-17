/** Turn-boundary cuts used by /fork and /rewind. */

import { describe, expect, it } from 'vitest'
import { SessionSeq, type SessionEvent } from '@deepseek-ai/dsh-session'
import { afterLatestTurn, beforeTurn, rewindPoints } from '../src/fork.ts'

/** Build a stored event; the cuts read only `type`, `seq`, and message data. */
const ev = (seq: number, type: string, data: unknown = {}): SessionEvent => ({ seq, type, data }) as unknown as SessionEvent
const user = (seq: number, text: string, kind = 'user'): SessionEvent =>
  ev(seq, 'user/message', { content: [{ type: 'text', text }], source: { kind } })

describe('fork cuts', () => {
  const log = [
    ev(0, 'session/created'),
    ev(1, 'turn/start'), user(2, '<reminder>', 'system-reminder'), user(3, 'first'), ev(4, 'assistant/message'), ev(5, 'turn/end'),
    ev(6, 'turn/start'), user(7, 'second'), ev(8, 'turn/end'),
    ev(9, 'turn/start'), user(10, 'third'),
  ]

  it('lists typed prompts per turn and skips injected context', () => {
    expect(rewindPoints(log).map(p => [p.startSeq, p.text])).toEqual([[1, 'first'], [6, 'second'], [9, 'third']])
  })

  it('cuts after the latest finished turn, ignoring a turn still open', () => {
    expect(afterLatestTurn(log)).toBe(8)
    expect(afterLatestTurn([ev(0, 'session/created'), ev(1, 'turn/start')])).toBeUndefined()
  })

  it('cuts before a turn start, never before the first event', () => {
    expect(beforeTurn(SessionSeq(6))).toBe(5)
    expect(beforeTurn(SessionSeq(0))).toBeUndefined()
  })
})
