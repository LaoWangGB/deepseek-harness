/**
 * Turn-boundary cuts for `/fork` and `/rewind`. Both cut a stored event log at
 * a point between turns, so the child never starts inside an open turn.
 * @module @deepseek-ai/dsh-tui/fork
 */

import { extractTextContent } from '@deepseek-ai/dsh-llm/message'
import { SessionSeq, type SessionEvent } from '@deepseek-ai/dsh-session'

/** One user turn that can be rewound to. */
export interface RewindPoint {
  /** Seq of the turn's `turn/start`. */
  readonly startSeq: SessionSeq
  /** The user's prompt text that opened the turn. */
  readonly text: string
}

/**
 * List the turns that have a typed user prompt, oldest first.
 * @param stored - events read from the Session's stored log.
 * @returns one entry per turn whose first human message has text.
 */
export function rewindPoints(stored: readonly SessionEvent[]): RewindPoint[] {
  const points: RewindPoint[] = []
  let open: SessionEvent | undefined
  let found = false
  for (const event of stored) {
    if (event.type === 'turn/start') { open = event; found = false; continue }
    if (event.type === 'turn/end') { open = undefined; continue }
    if (open === undefined || found || event.type !== 'user/message' || event.data.source.kind !== 'user') continue
    const text = extractTextContent(event.data.content)
    if (text === '') continue
    found = true
    points.push({ startSeq: open.seq, text })
  }
  return points
}

/**
 * The cut that keeps everything through the latest finished turn.
 * @param stored - events read from the Session's stored log.
 * @returns the inclusive boundary, or undefined when no turn has finished.
 */
export function afterLatestTurn(stored: readonly SessionEvent[]): SessionSeq | undefined {
  return stored.findLast(event => event.type === 'turn/end')?.seq
}

/**
 * The cut that keeps everything before a turn.
 * @param startSeq - seq of the turn's `turn/start`.
 * @returns the inclusive boundary, or undefined when the turn is the first event.
 */
export function beforeTurn(startSeq: SessionSeq): SessionSeq | undefined {
  return startSeq > 0 ? SessionSeq(startSeq - 1) : undefined
}
