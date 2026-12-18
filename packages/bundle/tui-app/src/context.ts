/**
 * `/skills`, `/deliverables`, and `/ref`: terminal views of the skill catalog, the files the model presented, and the
 * other Sessions a prompt can cite.
 * @module @deepseek-ai/dsh-tui/context
 */

/** One skill as the catalog lists it. */
export interface SkillRow {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly source: string
  readonly invocation: { readonly modelInvocable: boolean; readonly userInvocable: boolean }
}

/**
 * Render the skill catalog, or one skill in detail.
 * @param skills - winning skill summaries.
 * @param name - skill to show in detail; absent lists all.
 * @returns the lines to show.
 * @throws Error when `name` matches no skill.
 */
export function formatSkills(skills: readonly SkillRow[], name?: string): string[] {
  if (name !== undefined && name !== '') {
    const skill = skills.find(row => row.name === name)
    if (skill === undefined) throw new Error(`No skill named ${name}. Run /skills to list them.`)
    const lines = [skill.name, skill.description]
    if (skill.whenToUse !== undefined) lines.push(`When to use: ${skill.whenToUse}`)
    lines.push(`Source: ${skill.source}`, `Model can invoke: ${skill.invocation.modelInvocable ? 'yes' : 'no'}`)
    return lines
  }
  if (skills.length === 0) return ['No skills are installed. Add SKILL.md folders under .dsh/skills or .agents/skills.']
  const width = Math.min(28, Math.max(...skills.map(row => row.name.length)) + 2)
  return skills.map(row => `${row.name.padEnd(width)}${row.description.split('\n')[0] ?? ''}`)
}

/** One declared file delivery taken from the Session log. */
export interface DeliveryRow {
  readonly turn: number
  readonly files: readonly { readonly path: string; readonly description?: string }[]
}

/**
 * Render the files the model presented, newest turn last.
 * @param rows - deliveries in log order.
 * @returns the lines to show.
 */
export function formatDeliverables(rows: readonly DeliveryRow[]): string[] {
  const lines = rows.flatMap(row => row.files.map(file => `turn ${row.turn}  ${file.path}${file.description === undefined ? '' : `  ${file.description}`}`))
  if (lines.length === 0) return ['The model has not presented any files in this Session.']
  return [...lines, 'Preview one with /open <path>.']
}

/** One Session another prompt may cite. */
export interface RefCandidate {
  readonly sessionId: string
  readonly label: string
  readonly displayTitle?: string
  readonly sameWorkspace: boolean
}

/**
 * Choose the picker row text of a citable Session.
 * @param candidate - the candidate Session.
 * @returns the title and a short location hint.
 */
export function refLabel(candidate: RefCandidate): { label: string; detail: string } {
  return { label: candidate.displayTitle ?? candidate.label, detail: candidate.sameWorkspace ? 'this directory' : 'other directory' }
}
