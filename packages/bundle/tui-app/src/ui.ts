/**
 * Ink components for the terminal app. Written with `createElement` so the
 * package needs no JSX compiler setting.
 * @module @deepseek-ai/dsh-tui/ui
 */

import { createElement as h, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react'
import { Box, Static, Text, useApp, useInput } from 'ink'
import type { Controller, Entry } from './controller.ts'
import { COMMANDS } from './commands.ts'
import { accept, applyKey, completionAt, EMPTY, History, moveLine, type Buffer } from './input.ts'

const MAX_TOOL_LINES = 8
const MAX_SUGGESTIONS = 8

/** Clip text to a number of lines with a trailing count. */
function clip(text: string, lines = MAX_TOOL_LINES): string {
  const all = text.split('\n')
  return all.length <= lines ? text : `${all.slice(0, lines).join('\n')}\n… (${all.length - lines} more lines)`
}

/** Compact one-line tool argument preview. */
function argPreview(args: string): string {
  try {
    const parsed: unknown = JSON.parse(args)
    if (typeof parsed === 'object' && parsed !== null) {
      const first = Object.values(parsed)[0]
      if (typeof first === 'string') return first.split('\n')[0]!.slice(0, 100)
    }
  } catch (error: unknown) {
    // Streamed arguments may be partial JSON; show them raw.
    void error
  }
  return args.slice(0, 100)
}

/** One committed transcript row. */
function EntryView({ entry }: { entry: Entry }): ReactElement {
  switch (entry.kind) {
    case 'user':
      return h(Box, { marginTop: 1 }, h(Text, { color: 'cyan' }, '> '), h(Text, null, entry.text))
    case 'assistant':
      return h(Box, { marginTop: 1 }, h(Text, { color: 'green' }, '● '), h(Text, null, entry.text))
    case 'reasoning':
      return h(Box, { marginTop: 1 }, h(Text, { dimColor: true, italic: true }, clip(entry.text, 6)))
    case 'tool':
      return h(Box, { flexDirection: 'column', marginTop: 1 },
        h(Text, { color: 'yellow' }, `⏺ ${entry.name}`, h(Text, { dimColor: true }, `  ${argPreview(entry.args)}`)),
        entry.result === undefined
          ? h(Text, { dimColor: true }, '  running…')
          : entry.isError === true
            ? h(Text, { color: 'red' }, `  ⎿ ${clip(entry.result)}`)
            : h(Text, { dimColor: true }, `  ⎿ ${clip(entry.result)}`))
    case 'notice':
      return h(Text, { color: entry.level === 'error' ? 'red' : 'gray' }, entry.text)
  }
}

/** One completion candidate. */
export interface Suggestion {
  /** Shown in the list. */
  readonly label: string
  /** Text written over the token. */
  readonly insert: string
  /** Whether the token is finished, so a space follows. */
  readonly finish: boolean
}

/** Props of the application root. */
export interface AppProps {
  controller: Controller
  /** Submit user text; slash lines are handled by the host. */
  onSubmit(text: string): void
  /** Interrupt the running turn. */
  onInterrupt(): void
  /** Candidates for an `@file` token. */
  completeFiles(query: string, quoted: boolean, signal: AbortSignal): Promise<readonly Suggestion[]>
  /** Display facts for the status line; read on every render. */
  status(): { model: string; cwd: string }
}

/** The prompt box with a visible cursor. */
function PromptView({ buffer, dim }: { buffer: Buffer; dim: boolean }): ReactElement {
  const before = buffer.text.slice(0, buffer.cursor)
  const at = buffer.text[buffer.cursor]
  const after = buffer.text.slice(buffer.cursor + (at === undefined ? 0 : 1))
  return h(Box, { borderStyle: 'round', borderColor: dim ? 'gray' : 'cyan', paddingX: 1 },
    h(Text, null, '> ', before, h(Text, { inverse: true }, at === undefined || at === '\n' ? ' ' : at), at === '\n' ? '\n' : '', after))
}

/** Application root: transcript, live stream, modals, prompt, suggestions, and status line. */
export function App({ controller, onSubmit, onInterrupt, completeFiles, status }: AppProps): ReactElement {
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot)
  const [buffer, setBuffer] = useState<Buffer>(EMPTY)
  const [suggestions, setSuggestions] = useState<readonly Suggestion[]>([])
  const [selected, setSelected] = useState(0)
  const [pickerIndex, setPickerIndex] = useState(0)
  const history = useRef(new History()).current
  const { exit } = useApp()

  const completion = useMemo(() => completionAt(buffer), [buffer])
  useEffect(() => {
    setSelected(0)
    if (completion === undefined) { setSuggestions([]); return undefined }
    if (completion.kind === 'slash') {
      setSuggestions(COMMANDS.filter(c => c.name.startsWith(completion.query))
        .map(c => ({ label: `/${c.name}  ${c.summary}`, insert: `/${c.name}`, finish: true })))
      return undefined
    }
    const abort = new AbortController()
    completeFiles(completion.query, completion.quoted, abort.signal)
      .then(found => { if (!abort.signal.aborted) setSuggestions(found.slice(0, MAX_SUGGESTIONS)) })
      .catch(() => { if (!abort.signal.aborted) setSuggestions([]) })
    return () => { abort.abort() }
  }, [completion?.kind, completion?.query, completion?.start])

  const acceptSuggestion = (): void => {
    const choice = suggestions[selected]
    if (choice === undefined || completion === undefined) return
    setBuffer(accept(buffer, completion, choice.insert, choice.finish))
  }

  useInput((char, key) => {
    const approval = state.approval
    if (approval !== undefined) {
      if (char === 'y' || char === 'Y' || key.return) approval.answer(true)
      else if (char === 'n' || char === 'N' || key.escape) approval.answer(false)
      return
    }
    const picker = state.picker
    if (picker !== undefined) {
      if (key.escape || (key.ctrl && char === 'c')) controller.setPicker(undefined)
      else if (key.upArrow) setPickerIndex(i => Math.max(0, i - 1))
      else if (key.downArrow) setPickerIndex(i => Math.min(picker.items.length - 1, i + 1))
      else if (key.return) {
        const item = picker.items[pickerIndex]
        controller.setPicker(undefined)
        setPickerIndex(0)
        if (item !== undefined) picker.onPick(item.value)
      }
      return
    }
    if (key.ctrl && char === 'c') {
      if (state.status === 'running') onInterrupt()
      else if (buffer.text !== '') setBuffer(EMPTY)
      else exit()
      return
    }
    if (key.ctrl && char === 'd' && buffer.text === '') { exit(); return }
    if (key.escape) {
      if (suggestions.length > 0) setSuggestions([])
      else if (state.status === 'running') onInterrupt()
      return
    }
    if (suggestions.length > 0) {
      if (key.upArrow) { setSelected(i => Math.max(0, i - 1)); return }
      if (key.downArrow) { setSelected(i => Math.min(suggestions.length - 1, i + 1)); return }
      const exactSlash = completion?.kind === 'slash' && suggestions[selected]?.insert === buffer.text
      if (key.tab || (key.return && !exactSlash)) { acceptSuggestion(); return }
    }
    if (key.upArrow || key.downArrow) {
      const moved = moveLine(buffer, key.upArrow ? -1 : 1)
      if (moved !== undefined) { setBuffer(moved); return }
      const entry = key.upArrow ? history.older(buffer.text) : history.newer()
      if (entry !== undefined) setBuffer({ text: entry, cursor: entry.length })
      return
    }
    const edited = applyKey(buffer, char, {
      ctrl: key.ctrl, meta: key.meta, shift: key.shift, backspace: key.backspace || key.delete && char === '',
      delete: false, leftArrow: key.leftArrow, rightArrow: key.rightArrow, return: key.return,
    })
    if (edited !== undefined) { setBuffer(edited); return }
    if (key.return) {
      const text = buffer.text.trim()
      if (text === '') return
      history.push(text)
      setBuffer(EMPTY)
      onSubmit(text)
    }
  })

  const live = state.live
  const { model, cwd } = status()
  return h(Box, { flexDirection: 'column' },
    h(Static<Entry>, { key: state.epoch, items: [...state.entries], children: (entry: Entry) => h(EntryView, { key: entry.id, entry }) }),
    live.reasoning === '' ? null : h(Text, { dimColor: true, italic: true }, clip(live.reasoning, 4)),
    live.text === '' ? null : h(Box, null, h(Text, { color: 'green' }, '● '), h(Text, null, live.text)),
    state.approval === undefined ? null : h(Box, { borderStyle: 'round', borderColor: 'yellow', flexDirection: 'column', paddingX: 1 },
      h(Text, { bold: true }, `Allow ${state.approval.toolName}?`),
      state.approval.reason === undefined ? null : h(Text, null, state.approval.reason),
      h(Text, { dimColor: true }, '[y] allow once   [n] reject')),
    state.picker === undefined ? null : h(Box, { borderStyle: 'round', borderColor: 'magenta', flexDirection: 'column', paddingX: 1 },
      h(Text, { bold: true }, state.picker.title),
      ...state.picker.items.slice(Math.max(0, pickerIndex - 7), Math.max(0, pickerIndex - 7) + 15).map((item, offset) => {
        const index = Math.max(0, pickerIndex - 7) + offset
        return h(Text, { key: item.value, inverse: index === pickerIndex }, `${index === pickerIndex ? '›' : ' '} ${item.label}`,
          item.detail === undefined ? '' : `  ${item.detail}`)
      }),
      h(Text, { dimColor: true }, '↑/↓ move   Enter select   Esc cancel')),
    state.picker !== undefined || state.approval !== undefined ? null : h(PromptView, { buffer, dim: state.status === 'running' }),
    suggestions.length === 0 || state.picker !== undefined ? null : h(Box, { flexDirection: 'column', paddingX: 2 },
      ...suggestions.map((s, i) => h(Text, { key: s.insert, inverse: i === selected, dimColor: i !== selected }, s.label))),
    h(Text, { dimColor: true }, `${state.status === 'running' ? '⠿ working (Esc to interrupt)' : 'ready'}  ·  ${model}  ·  ${cwd}  ·  /help`))
}
