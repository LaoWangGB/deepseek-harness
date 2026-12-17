/**
 * Ink components for the terminal app. Written with `createElement` so the
 * package needs no JSX compiler setting.
 * @module @deepseek-ai/dsh-tui/ui
 */

import { createElement as h, useState, useSyncExternalStore, type ReactElement } from 'react'
import { Box, Static, Text, useApp, useInput } from 'ink'
import type { Controller, Entry } from './controller.ts'

const MAX_TOOL_LINES = 8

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

/** Props of the application root. */
export interface AppProps {
  controller: Controller
  /** Submit user text; slash lines are handled by the host. */
  onSubmit(text: string): void
  /** Interrupt the running turn. */
  onInterrupt(): void
  /** Display facts for the status line. */
  model: string
  cwd: string
}

/** Application root: transcript, live stream, approval prompt, input, and status line. */
export function App({ controller, onSubmit, onInterrupt, model, cwd }: AppProps): ReactElement {
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot)
  const [input, setInput] = useState('')
  const { exit } = useApp()

  useInput((char, key) => {
    const approval = state.approval
    if (approval !== undefined) {
      if (char === 'y' || char === 'Y' || key.return) approval.answer(true)
      else if (char === 'n' || char === 'N' || key.escape) approval.answer(false)
      return
    }
    if (key.ctrl && char === 'c') {
      if (state.status === 'running') onInterrupt()
      else exit()
      return
    }
    if (key.ctrl && char === 'd' && input === '') { exit(); return }
    if (key.escape && state.status === 'running') { onInterrupt(); return }
    if (key.return) {
      const text = input.trim()
      if (text !== '') { setInput(''); onSubmit(text) }
      return
    }
    if (key.backspace || key.delete) { setInput(value => value.slice(0, -1)); return }
    if (key.ctrl || key.meta || key.upArrow || key.downArrow || key.leftArrow || key.rightArrow || key.tab) return
    if (char !== '') setInput(value => value + char)
  })

  const live = state.live
  return h(Box, { flexDirection: 'column' },
    h(Static<Entry>, { items: [...state.entries], children: (entry: Entry) => h(EntryView, { key: entry.id, entry }) }),
    live.reasoning === '' ? null : h(Text, { dimColor: true, italic: true }, clip(live.reasoning, 4)),
    live.text === '' ? null : h(Box, null, h(Text, { color: 'green' }, '● '), h(Text, null, live.text)),
    state.approval === undefined ? null : h(Box, { borderStyle: 'round', borderColor: 'yellow', flexDirection: 'column', paddingX: 1 },
      h(Text, { bold: true }, `Allow ${state.approval.toolName}?`),
      state.approval.reason === undefined ? null : h(Text, null, state.approval.reason),
      h(Text, { dimColor: true }, '[y] allow once   [n] reject')),
    h(Box, { borderStyle: 'round', borderColor: state.status === 'running' ? 'gray' : 'cyan', paddingX: 1 },
      h(Text, null, input === '' && state.status === 'running' ? '' : '> ', input), h(Text, { inverse: true }, ' ')),
    h(Text, { dimColor: true }, `${state.status === 'running' ? '⠿ working (Esc to interrupt)' : 'ready'}  ·  ${model}  ·  ${cwd}  ·  /help`))
}
