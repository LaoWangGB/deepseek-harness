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
  const seconds = Number(match[1]) * (UNIT_SECONDS[match[2] ?? ''] ?? 0)
  return seconds > 0 ? seconds : undefined
}

/** Usage text shown for any malformed line. */
export const SCHEDULE_ADD_USAGE = 'usage: /schedule add in <10m> <prompt> | every <1h> <prompt> | daily <HH:MM> <prompt>'
  + ' | weekly <mon,wed> <HH:MM> <prompt> | cron <min hour dom mon dow> <prompt>'

const WEEKDAYS: Readonly<Record<string, number>> = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 }

/**
 * Convert `mon,wed,fri` or `weekdays` to sorted unique ISO weekday numbers.
 * @param word - comma-separated three-letter weekday names.
 * @returns the weekday numbers, or undefined when a name is unknown.
 */
export function parseWeekdays(word: string): number[] | undefined {
  if (word === 'weekdays') return [1, 2, 3, 4, 5]
  const days = new Set<number>()
  for (const name of word.toLowerCase().split(',')) {
    const day = WEEKDAYS[name]
    if (day === undefined) return undefined
    days.add(day)
  }
  return [...days].sort((a, b) => a - b)
}

function clockTime(word: string): string | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(word)
  if (match === null || Number(match[1]) > 23 || Number(match[2]) > 59) return undefined
  return `${(match[1] ?? '').padStart(2, '0')}:${match[2]}:00`
}

/**
 * Parse the text after `/schedule add`.
 * @param text - timing words and prompt: `in 10m`, `every 1h`, `daily 09:00`, `weekly mon,fri 09:00`, or `cron 0 9 * * 1-5`,
 *   each followed by `<prompt>`.
 * @param timeZone - IANA zone used for calendar timing.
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
    const time = clockTime(when)
    if (time === undefined) throw new Error(SCHEDULE_ADD_USAGE)
    return { prompt, timing: { kind: 'daily', daily: { time, time_zone: timeZone } } }
  }
  if (kind === 'weekly') {
    const weekdays = parseWeekdays(when)
    const time = clockTime(rest[0] ?? '')
    const weeklyPrompt = rest.slice(1).join(' ').trim()
    if (weekdays === undefined || time === undefined || weeklyPrompt === '') throw new Error(SCHEDULE_ADD_USAGE)
    return { prompt: weeklyPrompt, timing: { kind: 'weekly', weekly: { time, time_zone: timeZone, weekdays } } }
  }
  if (kind === 'cron') {
    const fields = [when, ...rest.slice(0, 4)]
    const cronPrompt = rest.slice(4).join(' ').trim()
    if (fields.length !== 5 || cronPrompt === '') throw new Error(SCHEDULE_ADD_USAGE)
    return { prompt: cronPrompt, timing: { kind: 'cron', cron: { expression: fields.join(' '), time_zone: timeZone } } }
  }
  throw new Error(SCHEDULE_ADD_USAGE)
}

/**
 * Derive a short task title from its prompt.
 * @param prompt - the task prompt.
 * @returns the first line, at most 48 characters.
 */
export function titleOf(prompt: string): string {
  const line = (prompt.split('\n')[0] ?? '').trim()
  return line.length <= 48 ? line : `${line.slice(0, 47)}…`
}
