/**
 * Plain-text renderings of the Web side panels: file changes, file listings,
 * statistics, and outlines. Every function is pure so it can be tested without a terminal.
 * @module @deepseek-ai/dsh-tui/panels
 */

import type { WorkspaceChangesSummary, WorkspaceFileDiff } from '@deepseek-ai/dsh-workspace-changes/types'

/**
 * List the files of one turn's change summary, numbered for `/diff <n>`.
 * @param summary - the summary served by the workspace-changes service.
 * @returns one line per file preceded by a header line.
 */
export function formatChangeList(summary: WorkspaceChangesSummary): string[] {
  const header = `Turn ${summary.turn}: ${summary.total} file(s) changed, +${summary.added} -${summary.deleted}. Use /diff <n> for one file.`
  const rows = summary.files.map((file, i) => {
    let counts = `+${file.added} -${file.deleted}`
    if (file.binary === true) counts = 'binary'
    else if (file.oversized === true) counts = 'too large'
    return `${String(i + 1).padStart(3)}  ${counts.padEnd(12)}${file.display}`
  })
  const omitted = summary.total - summary.files.length
  return [header, ...rows, ...omitted > 0 ? [`… ${omitted} more file(s) not listed`] : []]
}

/**
 * Render one file comparison as unified-diff text.
 * @param diff - the comparison served by the workspace-changes service.
 * @returns the lines to show.
 */
export function formatDiff(diff: WorkspaceFileDiff): string[] {
  if (diff.kind === 'binary') return [`${diff.display}: binary file, no line comparison.`]
  if (diff.kind === 'oversized') return [`${diff.display}: file too large for a line comparison.`]
  const state = [diff.before ? '' : 'new file', diff.after ? '' : 'deleted'].filter(part => part !== '').join(', ')
  const head = `${diff.display}${state === '' ? '' : ` (${state})`}${diff.coarse ? ' [coarse comparison]' : ''}`
  if (diff.hunks.length === 0) return [head, 'No line changes.']
  return [head, ...diff.hunks.flatMap(hunk => [`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`, ...hunk.lines])]
}

/** Whole-log figures of the `sessionStats` projection that {@link formatStats} reads. */
export interface StatsInput {
  readonly turns: number
  readonly steps: number
  readonly llmMs: number
  readonly toolMs: number
  readonly ttftMs: number
  readonly ttftSteps: number
  readonly decodeMs: number
  readonly decodeTokens: number
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`
}

/**
 * Render whole-log conversation statistics.
 * @param stats - the `sessionStats` projection state.
 * @returns the lines to show.
 */
export function formatStats(stats: StatsInput): string[] {
  const ttft = stats.ttftSteps === 0 ? 'n/a' : `${Math.round(stats.ttftMs / stats.ttftSteps)} ms`
  const rate = stats.decodeMs === 0 ? 'n/a' : `${(stats.decodeTokens / (stats.decodeMs / 1000)).toFixed(1)} tokens/s`
  return [
    `turns          ${stats.turns}`,
    `steps          ${stats.steps}`,
    `model time     ${seconds(stats.llmMs)}`,
    `tool time      ${seconds(stats.toolMs)}`,
    `first token    ${ttft} (mean)`,
    `decode speed   ${rate}`,
  ]
}

/** One entry of the `turnOutline` projection that {@link formatOutline} reads. */
export interface OutlineInput {
  readonly turn: number
  readonly seq: number
  readonly prompt: string
  readonly response: string
}

/**
 * Render the turn outline: the first prompt and final response preview of every turn.
 * @param turns - outline entries in turn order.
 * @returns the lines to show.
 */
export function formatOutline(turns: readonly OutlineInput[]): string[] {
  if (turns.length === 0) return ['No turns yet.']
  return turns.flatMap((entry) => {
    const lines = [`Turn ${entry.turn}  (event ${entry.seq})`, `  > ${entry.prompt === '' ? '(no prompt)' : entry.prompt}`]
    if (entry.response !== '') lines.push(`  < ${entry.response.split('\n').join('\n    ')}`)
    return lines
  })
}

/** One ledger row of {@link formatTrajectory}. */
export interface TrajectoryEvent {
  readonly seq: number
  readonly time: number
  readonly type: string
  /** Short description of the event; empty when the type has none. */
  readonly brief: string
  /** Turn the event belongs to, when the log records one. */
  readonly turn?: number
}

/**
 * Render a turn-aware event ledger with offsets from the first listed event.
 * @param events - ledger rows in log order.
 * @param turn - when given, only rows of this turn.
 * @returns the lines to show, capped to the newest 200 rows.
 */
export function formatTrajectory(events: readonly TrajectoryEvent[], turn?: number): string[] {
  const rows = turn === undefined ? events : events.filter(event => event.turn === turn)
  if (rows.length === 0) return [turn === undefined ? 'No events yet.' : `No events for turn ${turn}.`]
  const origin = rows[0]?.time ?? 0
  const shown = rows.slice(-200)
  const lines = shown.map(row => `${String(row.seq).padStart(5)}  +${((row.time - origin) / 1000).toFixed(2).padStart(7)}s  ${row.type.padEnd(18)}${row.brief}`)
  return rows.length > shown.length ? [`… ${rows.length - shown.length} earlier event(s) omitted; use /trajectory <turn>`, ...lines] : lines
}

/** One Team task that {@link formatTeam} reads. */
export interface TeamTaskInput {
  readonly id: string
  readonly subject: string
  readonly status: string
  readonly ready: boolean
  readonly blockedBy: readonly string[]
  readonly ownerName?: string
}

/**
 * Render the Agent Team task board.
 * @param enabled - whether Team mode is on for the Session.
 * @param tasks - the board tasks.
 * @returns the lines to show.
 */
export function formatTeam(enabled: boolean, tasks: readonly TeamTaskInput[]): string[] {
  const head = `Team mode is ${enabled ? 'on' : 'off'}.`
  if (tasks.length === 0) return [head, 'No Team tasks.']
  return [head, ...tasks.map((task) => {
    const blocked = task.blockedBy.length === 0 ? '' : `  blocked by ${task.blockedBy.join(', ')}`
    const owner = task.ownerName === undefined ? '' : `  @${task.ownerName}`
    return `${task.id}  ${task.status}${task.ready ? ' (ready)' : ''}  ${task.subject}${owner}${blocked}`
  })]
}

/**
 * Narrow an untyped projection value to {@link StatsInput}.
 * @param value - projection state of the `sessionStats` key.
 * @returns whether every figure is a finite number.
 */
export function isStats(value: unknown): value is StatsInput {
  if (typeof value !== 'object' || value === null) return false
  return ['turns', 'steps', 'llmMs', 'toolMs', 'ttftMs', 'ttftSteps', 'decodeMs', 'decodeTokens']
    .every(key => Number.isFinite((value as Record<string, unknown>)[key]))
}

/**
 * Narrow an untyped projection value to the outline entries of the `turnOutline` key.
 * @param value - projection state of the `turnOutline` key.
 * @returns the entries, or undefined when the value has none.
 */
export function outlineTurns(value: unknown): readonly OutlineInput[] | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const turns = (value as Record<string, unknown>).turns
  return Array.isArray(turns) ? turns as OutlineInput[] : undefined
}
