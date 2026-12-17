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
