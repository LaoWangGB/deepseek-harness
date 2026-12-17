/** `/feedback` logic over a fake service. */

import { describe, expect, it, vi } from 'vitest'
import { runFeedback, type FeedbackItem, type FeedbackPort } from '../src/feedback.ts'

function port(items: FeedbackItem[]): FeedbackPort & { put: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> } {
  return { list: async () => items, put: vi.fn(async () => {}), remove: vi.fn(async () => {}) }
}

describe('runFeedback', () => {
  it('lists feedback', async () => {
    expect(await runFeedback(port([]), 'm1', '')).toEqual(['No feedback recorded in this Session.'])
    expect(await runFeedback(port([{ messageId: 'm1', rating: 'negative', note: 'wrong', version: 'v' }]), 'm1', '')).toEqual(['-  m1  wrong'])
  })

  it('creates feedback requiring no existing item, then replaces it by version', async () => {
    const p = port([])
    await runFeedback(p, 'm1', 'down too slow')
    expect(p.put).toHaveBeenCalledWith('m1', 'negative', 'too slow', null)
    const q = port([{ messageId: 'm1', rating: 'negative', version: 'v1' }])
    await runFeedback(q, 'm1', 'up')
    expect(q.put).toHaveBeenCalledWith('m1', 'positive', undefined, 'v1')
  })

  it('removes feedback and rejects bad lines or a missing answer', async () => {
    const p = port([{ messageId: 'm1', rating: 'positive', version: 'v1' }])
    expect(await runFeedback(p, 'm1', 'clear')).toEqual(['Feedback removed.'])
    expect(p.remove).toHaveBeenCalledWith('m1', 'v1')
    expect(await runFeedback(port([]), 'm1', 'clear')).toEqual(['The latest answer has no feedback.'])
    await expect(runFeedback(p, 'm1', 'sideways')).rejects.toThrow('usage')
    await expect(runFeedback(p, undefined, 'up')).rejects.toThrow('no assistant message')
  })
})
