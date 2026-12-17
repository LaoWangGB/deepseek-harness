/**
 * Parser for the `/schedule add` timing words. It produces the request fields
 * the Schedule service accepts and leaves validation of ranges to the service.
 * @module @deepseek-ai/dsh-tui/schedule-args
 */

import type { ScheduleTiming } from '@deepseek-ai/dsh-schedule'

/** A parsed `/schedule add` line. */
export interface ParsedSchedule {
  readonly timing: ScheduleTiming
  readonly prompt: string
}

const UNIT_SECONDS: Readonly<Record<string, number>> = { s: 1, m: 60, h: 3600, d: 86400 }

/**
 * Convert `90s`, `10m`, `2h`, or `1d` to seconds.
 * @param word - duration token.
 * @returns seconds, or undefined when the token is not a duration.
 */
export function parseDuration(word: string): number | undefined {
  const match = /^(\d+)([smhd])$/.exec(word)
  if (match === null) return undefined
  const seconds = Number(match[1]) * UNIT_SECONDS[match[2]!]!
  return seconds > 0 ? seconds : undefined
}

/** Usage text shown for any malformed line. */
export const SCHEDULE_ADD_USAGE = 'usage: /schedule add in <10m> <prompt> | every <1h> <prompt> | daily <HH:MM> <prompt>'

/**
 * Parse the text after `/schedule add`.
 * @param text - `in 10m <prompt>`, `every 1h <prompt>`, or `daily 09:00 <prompt>`.
 * @param timeZone - IANA zone used for `daily`.
 * @returns the timing and prompt.
 * @throws Error with the usage text when the line is malformed.
 */
export function parseScheduleAdd(text: string, timeZone: string): ParsedSchedule {
  const [kind, when, ...rest] = text.trim().split(/\s+/)
  const prompt = rest.join(' ').trim()
  if (kind === undefined || when === undefined || prompt === '') throw new Error(SCHEDULE_ADD_USAGE)
  if (kind === 'in' || kind === 'every') {
    const seconds = parseDuration(when)
    if (seconds === undefined) throw new Error(SCHEDULE_ADD_USAGE)
    return { prompt, timing: kind === 'in' ? { kind: 'after', after_seconds: seconds } : { kind: 'every', every_seconds: seconds } }
  }
  if (kind === 'daily') {
    const match = /^(\d{1,2}):(\d{2})$/.exec(when)
    if (match === null || Number(match[1]) > 23 || Number(match[2]) > 59) throw new Error(SCHEDULE_ADD_USAGE)
    return { prompt, timing: { kind: 'daily', daily: { time: `${match[1]!.padStart(2, '0')}:${match[2]}:00`, time_zone: timeZone } } }
  }
  throw new Error(SCHEDULE_ADD_USAGE)
}

/**
 * Derive a short task title from its prompt.
 * @param prompt - the task prompt.
 * @returns the first line, at most 48 characters.
 */
export function titleOf(prompt: string): string {
  const line = prompt.split('\n')[0]!.trim()
  return line.length <= 48 ? line : `${line.slice(0, 47)}…`
}
