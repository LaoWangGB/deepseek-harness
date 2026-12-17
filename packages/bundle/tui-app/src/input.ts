/**
 * Prompt editing state: a pure buffer with a cursor, multi-line text, and
 * submission history. The Ink layer feeds it decoded keys and renders the result.
 * @module @deepseek-ai/dsh-tui/input
 */

/** Editable text and the cursor offset (0..text.length). */
export interface Buffer {
  readonly text: string
  readonly cursor: number
}

/** The empty buffer. */
export const EMPTY: Buffer = { text: '', cursor: 0 }

/** Keys the editor understands, decoded from Ink's `useInput`. */
export interface EditKey {
  readonly ctrl: boolean
  readonly meta: boolean
  readonly shift: boolean
  readonly backspace: boolean
  readonly delete: boolean
  readonly leftArrow: boolean
  readonly rightArrow: boolean
  readonly return: boolean
}

/**
 * Insert text at the cursor. Carriage returns from a paste become newlines.
 * @param b - current buffer.
 * @param s - text to insert.
 * @returns the edited buffer.
 */
export function insert(b: Buffer, s: string): Buffer {
  const clean = s.replace(/\r\n?/g, '\n')
  return { text: b.text.slice(0, b.cursor) + clean + b.text.slice(b.cursor), cursor: b.cursor + clean.length }
}

/** Start offset of the line containing `at`. */
function lineStart(text: string, at: number): number {
  return text.lastIndexOf('\n', at - 1) + 1
}

/** End offset (exclusive of the newline) of the line containing `at`. */
function lineEnd(text: string, at: number): number {
  const index = text.indexOf('\n', at)
  return index === -1 ? text.length : index
}

/** Offset of the start of the word before `at`. */
function wordStart(text: string, at: number): number {
  let i = at
  while (i > 0 && /\s/.test(text.charAt(i - 1))) i -= 1
  while (i > 0 && !/\s/.test(text.charAt(i - 1))) i -= 1
  return i
}

/**
 * Apply one key press.
 * @param b - current buffer.
 * @param input - printable text of the key press (may be a paste).
 * @param key - decoded modifier and navigation flags.
 * @returns the edited buffer, or undefined when the key is not an editing key.
 */
export function applyKey(b: Buffer, input: string, key: EditKey): Buffer | undefined {
  if (key.return) {
    // Shift/Alt+Enter, or a trailing backslash, continues on a new line.
    if (key.shift || key.meta) return insert(b, '\n')
    if (b.text[b.cursor - 1] === '\\') return { text: `${b.text.slice(0, b.cursor - 1)}\n${b.text.slice(b.cursor)}`, cursor: b.cursor }
    return undefined
  }
  if (key.backspace) return b.cursor === 0 ? b : { text: b.text.slice(0, b.cursor - 1) + b.text.slice(b.cursor), cursor: b.cursor - 1 }
  if (key.delete) return b.cursor >= b.text.length ? b : { text: b.text.slice(0, b.cursor) + b.text.slice(b.cursor + 1), cursor: b.cursor }
  if (key.leftArrow) return { ...b, cursor: key.meta || key.ctrl ? wordStart(b.text, b.cursor) : Math.max(0, b.cursor - 1) }
  if (key.rightArrow) return { ...b, cursor: Math.min(b.text.length, b.cursor + 1) }
  if (key.ctrl) {
    switch (input) {
      case 'a': return { ...b, cursor: lineStart(b.text, b.cursor) }
      case 'e': return { ...b, cursor: lineEnd(b.text, b.cursor) }
      case 'u': {
        const start = lineStart(b.text, b.cursor)
        return { text: b.text.slice(0, start) + b.text.slice(b.cursor), cursor: start }
      }
      case 'k': return { ...b, text: b.text.slice(0, b.cursor) + b.text.slice(lineEnd(b.text, b.cursor)) }
      case 'w': {
        const start = wordStart(b.text, b.cursor)
        return { text: b.text.slice(0, start) + b.text.slice(b.cursor), cursor: start }
      }
      default: return undefined
    }
  }
  if (key.meta || input === '') return undefined
  return insert(b, input)
}

/**
 * Move the cursor one line up or down, keeping the column where possible.
 * @param b - current buffer.
 * @param direction - -1 for up, 1 for down.
 * @returns the moved buffer, or undefined at the first or last line.
 */
export function moveLine(b: Buffer, direction: -1 | 1): Buffer | undefined {
  const start = lineStart(b.text, b.cursor)
  const column = b.cursor - start
  if (direction === -1) {
    if (start === 0) return undefined
    const prevStart = lineStart(b.text, start - 1)
    return { ...b, cursor: Math.min(prevStart + column, start - 1) }
  }
  const end = lineEnd(b.text, b.cursor)
  if (end >= b.text.length) return undefined
  const nextStart = end + 1
  return { ...b, cursor: Math.min(nextStart + column, lineEnd(b.text, nextStart)) }
}

/** What the cursor is completing, if anything. */
export type Completion =
  | { readonly kind: 'slash'; readonly query: string; readonly start: number; readonly end: number }
  | { readonly kind: 'file'; readonly query: string; readonly quoted: boolean; readonly start: number; readonly end: number }

/**
 * Detect a slash-command or `@file` token ending at the cursor.
 * @param b - current buffer.
 * @returns the completion context, or undefined.
 */
export function completionAt(b: Buffer): Completion | undefined {
  const before = b.text.slice(0, b.cursor)
  const slash = /^\/(\S*)$/.exec(before)
  if (slash !== null) return { kind: 'slash', query: slash[1] ?? '', start: 0, end: b.cursor }
  const quoted = /(?:^|\s)(@"([^"]*))$/.exec(before)
  if (quoted !== null) {
    return { kind: 'file', query: quoted[2] ?? '', quoted: true, start: b.cursor - (quoted[1] ?? '').length, end: b.cursor }
  }
  const plain = /(?:^|\s)(@(\S*))$/.exec(before)
  if (plain !== null) {
    return { kind: 'file', query: plain[2] ?? '', quoted: false, start: b.cursor - (plain[1] ?? '').length, end: b.cursor }
  }
  return undefined
}

/**
 * Replace the completed token.
 * @param b - current buffer.
 * @param completion - range to replace.
 * @param replacement - text written in its place.
 * @param trailingSpace - whether to finish with a space, for a finished token.
 * @returns the edited buffer.
 */
export function accept(b: Buffer, completion: Completion, replacement: string, trailingSpace: boolean): Buffer {
  const tail = b.text.slice(completion.end)
  const filler = trailingSpace && !tail.startsWith(' ') ? ' ' : ''
  const text = b.text.slice(0, completion.start) + replacement + filler + tail
  return { text, cursor: completion.start + replacement.length + filler.length + (tail.startsWith(' ') && trailingSpace ? 1 : 0) }
}

/** Submission history with an unsent draft kept while browsing. */
export class History {
  private entries: string[] = []
  private index = -1
  private draft = ''

  /**
   * Record a submitted line; consecutive duplicates collapse.
   * @param line - the submitted prompt.
   */
  push(line: string): void {
    if (this.entries.at(-1) !== line) this.entries.push(line)
    this.index = -1
  }

  /**
   * Step to an older entry.
   * @param current - the text being edited, kept as the draft on the first step.
   * @returns the older entry, or undefined at the oldest.
   */
  older(current: string): string | undefined {
    if (this.entries.length === 0 || this.index === 0) return undefined
    if (this.index === -1) { this.draft = current; this.index = this.entries.length }
    this.index -= 1
    return this.entries[this.index]
  }

  /**
   * Step to a newer entry.
   * @returns the next newer entry or the draft; undefined when not browsing.
   */
  newer(): string | undefined {
    if (this.index === -1) return undefined
    this.index += 1
    if (this.index >= this.entries.length) { this.index = -1; return this.draft }
    return this.entries[this.index]
  }
}
