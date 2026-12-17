/**
 * `/feedback`: rate the latest assistant message through the message-feedback service.
 * @module @deepseek-ai/dsh-tui/feedback
 */

/** One stored rating as the service lists it. */
export interface FeedbackItem {
  readonly messageId: string
  readonly rating: 'positive' | 'negative'
  readonly note?: string
  readonly version: string
}

/** Narrow view of the message-feedback service for one Session. */
export interface FeedbackPort {
  list(): Promise<readonly FeedbackItem[]>
  put(messageId: string, rating: 'positive' | 'negative', note: string | undefined, ifVersion: string | null): Promise<void>
  remove(messageId: string, ifVersion: string): Promise<void>
}

/** Usage line for `/feedback`. */
export const FEEDBACK_USAGE = 'usage: /feedback | /feedback up [note] | /feedback down [note] | /feedback clear'

/**
 * Run one `/feedback` line against the latest assistant message.
 * @param port - the service for the current Session.
 * @param latestId - id of the latest assistant message, if any.
 * @param line - the words after `/feedback`.
 * @returns the lines to show.
 * @throws Error with the usage text for a malformed line, or when there is no message to rate.
 */
export async function runFeedback(port: FeedbackPort, latestId: string | undefined, line: string): Promise<string[]> {
  const [verb, ...words] = line.trim().split(/\s+/).filter(word => word !== '')
  const items = await port.list()
  if (verb === undefined) {
    return items.length === 0 ? ['No feedback recorded in this Session.'] : items.map(item => `${item.rating === 'positive' ? '+' : '-'}  ${item.messageId}${item.note === undefined ? '' : `  ${item.note}`}`)
  }
  if (verb !== 'up' && verb !== 'down' && verb !== 'clear') throw new Error(FEEDBACK_USAGE)
  if (latestId === undefined) throw new Error('There is no assistant message to rate yet.')
  const existing = items.find(item => item.messageId === latestId)
  if (verb === 'clear') {
    if (existing === undefined) return ['The latest answer has no feedback.']
    await port.remove(latestId, existing.version)
    return ['Feedback removed.']
  }
  const note = words.join(' ')
  await port.put(latestId, verb === 'up' ? 'positive' : 'negative', note === '' ? undefined : note, existing?.version ?? null)
  return [`Recorded ${verb === 'up' ? 'positive' : 'negative'} feedback for the latest answer.`]
}
