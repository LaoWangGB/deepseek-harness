/** `/skills`, `/deliverables`, and `/ref` formatting. */
import { describe, expect, it } from 'vitest'
import { formatDeliverables, formatSkills, refLabel, type SkillRow } from '../src/context.ts'

const skills: SkillRow[] = [
  { name: 'review', description: 'Review a diff.\nSecond line.', source: 'bundled', invocation: { modelInvocable: true, userInvocable: true } },
  { name: 'ship', description: 'Ship it', whenToUse: 'after tests pass', source: 'project-dsh', invocation: { modelInvocable: false, userInvocable: true } },
]

describe('formatSkills', () => {
  it('lists first description lines and explains an empty catalog', () => {
    expect(formatSkills(skills)).toEqual(['review  Review a diff.', 'ship    Ship it'])
    expect(formatSkills([])[0]).toContain('No skills')
  })

  it('shows one skill and rejects an unknown name', () => {
    expect(formatSkills(skills, 'ship')).toEqual(['ship', 'Ship it', 'When to use: after tests pass', 'Source: project-dsh', 'Model can invoke: no'])
    expect(() => formatSkills(skills, 'nope')).toThrow('No skill named nope')
  })
})

describe('formatDeliverables', () => {
  it('lists presented files with a hint, or says there are none', () => {
    expect(formatDeliverables([])[0]).toContain('not presented')
    expect(formatDeliverables([{ turn: 2, files: [{ path: 'a.md', description: 'notes' }, { path: 'b.txt' }] }]))
      .toEqual(['turn 2  a.md  notes', 'turn 2  b.txt', 'Preview one with /open <path>.'])
  })
})

describe('refLabel', () => {
  it('prefers the display title and marks the directory', () => {
    expect(refLabel({ sessionId: 's', label: 'L', displayTitle: 'T', sameWorkspace: true })).toEqual({ label: 'T', detail: 'this directory' })
    expect(refLabel({ sessionId: 's', label: 'L', sameWorkspace: false })).toEqual({ label: 'L', detail: 'other directory' })
  })
})
