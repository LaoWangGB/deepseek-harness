/** Timing word parsing for /schedule add. */

import { describe, expect, it } from 'vitest'
import { parseDuration, parseScheduleAdd, SCHEDULE_ADD_USAGE, titleOf } from '../src/schedule-args.ts'

describe('parseScheduleAdd', () => {
  it('parses one-shot, recurring, and daily timing', () => {
    expect(parseScheduleAdd('in 10m run the tests', 'UTC')).toEqual({ prompt: 'run the tests', timing: { kind: 'after', after_seconds: 600 } })
    expect(parseScheduleAdd('every 2h check CI', 'UTC').timing).toEqual({ kind: 'every', every_seconds: 7200 })
    expect(parseScheduleAdd('daily 9:05 standup', 'Asia/Shanghai').timing)
      .toEqual({ kind: 'daily', daily: { time: '09:05:00', time_zone: 'Asia/Shanghai' } })
  })

  it('parses weekly and cron timing', () => {
    expect(parseScheduleAdd('weekly mon,fri 9:30 review PRs', 'UTC')).toEqual({
      prompt: 'review PRs',
      timing: { kind: 'weekly', weekly: { time: '09:30:00', time_zone: 'UTC', weekdays: [1, 5] } },
    })
    expect(parseScheduleAdd('weekly weekdays 08:00 x', 'UTC').timing).toMatchObject({ weekly: { weekdays: [1, 2, 3, 4, 5] } })
    expect(parseScheduleAdd('cron 0 9 * * 1-5 standup', 'UTC')).toEqual({
      prompt: 'standup',
      timing: { kind: 'cron', cron: { expression: '0 9 * * 1-5', time_zone: 'UTC' } },
    })
  })

  it('rejects malformed lines with the usage text', () => {
    for (const bad of ['', 'in 10m', 'in ten run', 'every 0s x', 'daily 25:00 x', 'weekly mon x', 'weekly funday 09:00 x', 'cron 0 9 * * x']) {
      expect(() => parseScheduleAdd(bad, 'UTC'), bad).toThrow(SCHEDULE_ADD_USAGE)
    }
  })
})

describe('helpers', () => {
  it('converts durations and clips titles', () => {
    expect(parseDuration('1d')).toBe(86400)
    expect(parseDuration('5x')).toBeUndefined()
    expect(titleOf('x'.repeat(60))).toHaveLength(48)
    expect(titleOf('first\nsecond')).toBe('first')
  })
})
