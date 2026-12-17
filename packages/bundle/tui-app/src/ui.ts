/**
 * Ink components for the terminal app. Written with `createElement` so the
 * package needs no JSX compiler setting.
 * @module @deepseek-ai/dsh-tui/ui
 */

import { createElement as h, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react'
import { Box, Static, Text, useApp, useInput } from 'ink'
import type { Controller, Entry } from './controller.ts'
import { accept, applyKey, completionAt, EMPTY, History, insert, moveLine, type Buffer } from './input.ts'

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
  /** Every slash command the prompt can run: built-ins plus plugin commands. */
  slashCommands(): readonly { readonly name: string; readonly summary: string }[]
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
export function App({ controller, onSubmit, onInterrupt, slashCommands, completeFiles, status }: AppProps): ReactElement {
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot)
  const [buffer, setBuffer] = useState<Buffer>(EMPTY)
  const [suggestions, setSuggestions] = useState<readonly Suggestion[]>([])
  const [selected, setSelected] = useState(0)
  const [pickerIndex, setPickerIndex] = useState(0)
  const [qIndex, setQIndex] = useState(0)
  const [qChecked, setQChecked] = useState<ReadonlySet<number>>(new Set())
  const [secretText, setSecretText] = useState('')
  const [qCustom, setQCustom] = useState<Buffer | undefined>(undefined)
  const history = useRef(new History()).current
  const { exit } = useApp()

  useEffect(() => {
    if (state.draft !== undefined) setBuffer({ text: state.draft.text, cursor: state.draft.text.length })
  }, [state.draft?.nonce])

  const completion = useMemo(() => completionAt(buffer), [buffer])
  useEffect(() => {
    setSelected(0)
    if (completion === undefined) { setSuggestions([]); return undefined }
    if (completion.kind === 'slash') {
      setSuggestions(slashCommands().filter(c => c.name.startsWith(completion.query))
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
    const secret = state.secret
    if (secret !== undefined) {
      if (key.escape || (key.ctrl && char === 'c')) { setSecretText(''); controller.setSecret(undefined) }
      else if (key.return) {
        const value = secretText.trim()
        if (value !== '') { setSecretText(''); controller.setSecret(undefined); secret.onSubmit(value) }
      } else if (key.backspace || key.delete) setSecretText(v => v.slice(0, -1))
      else if (char !== '' && !key.ctrl && !key.meta) setSecretText(v => v + char.replace(/[\r\n]/g, ''))
      return
    }
    const question = state.question
    if (question !== undefined) {
      const total = question.options.length + 1 // the last row is "Other"
      const finish = (reply: { selected: string[]; custom?: string } | undefined): void => {
        setQIndex(0); setQChecked(new Set()); setQCustom(undefined)
        question.answer(reply)
      }
      if (qCustom !== undefined) {
        if (key.escape) { setQCustom(undefined); return }
        if (key.return) {
          const text = qCustom.text.trim()
          if (text !== '') finish({ selected: question.multiSelect ? [...qChecked].map(i => question.options[i]!.label) : [], custom: text })
          return
        }
        const edited = applyKey(qCustom, char, {
          ctrl: key.ctrl, meta: key.meta, shift: key.shift, backspace: key.backspace || key.delete && char === '',
          delete: false, leftArrow: key.leftArrow, rightArrow: key.rightArrow, return: false,
        })
        if (edited !== undefined) setQCustom(edited)
        else if (char !== '' && !key.ctrl && !key.meta) setQCustom(insert(qCustom, char))
        return
      }
      if (key.escape) { finish(undefined); return }
      if (key.upArrow) { setQIndex(i => Math.max(0, i - 1)); return }
      if (key.downArrow) { setQIndex(i => Math.min(total - 1, i + 1)); return }
      if (char === ' ' && question.multiSelect && qIndex < question.options.length) {
        setQChecked(prev => { const next = new Set(prev); if (!next.delete(qIndex)) next.add(qIndex); return next })
        return
      }
      if (key.return) {
        if (qIndex === question.options.length) { setQCustom(EMPTY); return }
        const picked = question.multiSelect && qChecked.size > 0 ? [...qChecked].sort() : [qIndex]
        finish({ selected: picked.map(i => question.options[i]!.label) })
      }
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
    state.todos.length === 0 || state.todos.every(t => t.status === 'completed') ? null : h(Box, { flexDirection: 'column', paddingX: 1 },
      ...state.todos.map((todo, i) => h(Text, { key: i, dimColor: todo.status !== 'in_progress', bold: todo.status === 'in_progress' },
        `${todo.status === 'completed' ? '☒' : todo.status === 'in_progress' ? '▣' : '☐'} ${todo.content}`))),
    state.approval === undefined ? null : h(Box, { borderStyle: 'round', borderColor: 'yellow', flexDirection: 'column', paddingX: 1 },
      h(Text, { bold: true }, `Allow ${state.approval.toolName}?`),
      state.approval.reason === undefined ? null : h(Text, null, state.approval.reason),
      h(Text, { dimColor: true }, '[y] allow once   [n] reject')),
    state.secret === undefined ? null : h(Box, { borderStyle: 'round', borderColor: 'red', flexDirection: 'column', paddingX: 1 },
      h(Text, { bold: true }, state.secret.title),
      h(Text, null, '> ', '*'.repeat(secretText.length), h(Text, { inverse: true }, ' ')),
      h(Text, { dimColor: true }, 'Enter save   Esc cancel   (input is hidden and never logged)')),
    state.question === undefined ? null : h(Box, { borderStyle: 'round', borderColor: 'blue', flexDirection: 'column', paddingX: 1 },
      h(Text, { bold: true }, [state.question.header, state.question.position].filter(Boolean).join('  '), ' ', state.question.question),
      state.question.detail === undefined ? null : h(Text, { dimColor: true }, state.question.detail),
      ...state.question.options.map((option, i) => h(Text, { key: option.label, inverse: i === qIndex && qCustom === undefined },
        `${i === qIndex ? '›' : ' '} ${state.question!.multiSelect ? (qChecked.has(i) ? '[x] ' : '[ ] ') : ''}${option.label}`,
        option.description === undefined ? '' : `  ${option.description}`)),
      qCustom === undefined
        ? h(Text, { key: 'other', inverse: qIndex === state.question.options.length }, `${qIndex === state.question.options.length ? '›' : ' '} Other… (type your own answer)`)
        : h(Text, { key: 'other-input' }, '  > ', qCustom.text.slice(0, qCustom.cursor), h(Text, { inverse: true }, qCustom.text[qCustom.cursor] ?? ' '), qCustom.text.slice(qCustom.cursor + 1)),
      h(Text, { dimColor: true }, state.question.multiSelect ? '↑/↓ move   Space toggle   Enter confirm   Esc skip' : '↑/↓ move   Enter select   Esc skip')),
    state.picker === undefined ? null : h(Box, { borderStyle: 'round', borderColor: 'magenta', flexDirection: 'column', paddingX: 1 },
      h(Text, { bold: true }, state.picker.title),
      ...state.picker.items.slice(Math.max(0, pickerIndex - 7), Math.max(0, pickerIndex - 7) + 15).map((item, offset) => {
        const index = Math.max(0, pickerIndex - 7) + offset
        return h(Text, { key: item.value, inverse: index === pickerIndex }, `${index === pickerIndex ? '›' : ' '} ${item.label}`,
          item.detail === undefined ? '' : `  ${item.detail}`)
      }),
      h(Text, { dimColor: true }, '↑/↓ move   Enter select   Esc cancel')),
    state.picker !== undefined || state.approval !== undefined || state.question !== undefined || state.secret !== undefined ? null : h(PromptView, { buffer, dim: state.status === 'running' }),
    suggestions.length === 0 || state.picker !== undefined ? null : h(Box, { flexDirection: 'column', paddingX: 2 },
      ...suggestions.map((s, i) => h(Text, { key: s.insert, inverse: i === selected, dimColor: i !== selected }, s.label))),
    h(Text, { dimColor: true }, `${state.status === 'running' ? '⠿ working (Esc to interrupt)' : 'ready'}  ·  ${model}  ·  ${cwd}  ·  /help`))
}
