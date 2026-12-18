---
description: "The dsh terminal bundle: an in-process Ink chat application over dsh-base, for users who cannot or do not want to run the Web app."
kind: "package-reference"
---

# @deepseek-ai/dsh-tui

English | [中文](README.zh.md)

## Summary

`dsh --profile tui` opens an interactive chat in the terminal with the same Agent, tools, permission presets, and persisted Sessions as the Web app. It runs inside the `dsh` process and opens no port, browser, or HTTP server, so it works on machines where only a terminal is available.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

```sh
export DEEPSEEK_API_KEY=...            # or run /login inside the app
dsh --profile tui                      # new Session
dsh --profile tui "explain this repo"  # new Session with a first prompt
dsh --profile tui --resume             # newest Session recorded in this directory
dsh --profile tui --resume <id>        # an exact Session
dsh --profile tui --permission-mode workspace-write --approval-policy ask
dsh --profile tui --lang zh            # interface language: en or zh (default follows DSH_LANG, LC_ALL, LANG)
```

The app needs an interactive terminal. Scripts use `--profile headless`.

### Prompt

| Key | Action |
|---|---|
| Enter | Send |
| Alt+Enter, or `\` then Enter | New line |
| ←/→, Ctrl+A/E | Move the cursor; Ctrl+U/K/W delete to line start, line end, previous word |
| ↑/↓ | Move between lines; on the first or last line, browse sent prompts |
| Tab or Enter on a suggestion | Accept a `/command` or `@file` completion |
| Esc | Close suggestions; interrupt a running turn |
| Ctrl+C | Interrupt a running turn; clear the prompt; then quit |
| Ctrl+D | Quit on an empty prompt |

`@path` inserts a file reference through the same service as the Web app. It does not attach file contents; the model reads the file with its tools.

### Dialogs

- **Approval:** `y` allows the request once, `n` or Esc rejects it.
- **Questions from the model:** choose with ↑/↓ and Enter; Space toggles in multi-select; the last row types a custom answer; Esc skips.
- **Pickers** for `/model`, `/effort`, and `/resume`: ↑/↓, Enter, Esc.

### Commands

| Command | Action |
|---|---|
| `/help` | List built-in and plugin commands |
| `/model [id]`, `/effort [id]` | Choose the model or reasoning effort for this Session |
| `/permissions [preset]`, `/approvals ask\|never` | Show or set the permission preset and approval policy |
| `/resume`, `/new` | Switch to an earlier Session of this directory, or start a new one |
| `/fork`, `/rewind` | Branch into a new Session at the latest finished turn; or go back before an earlier prompt, with that prompt returned to the input |
| `/schedule [add in\|every\|daily\|weekly\|cron …]`, `/schedule pause\|resume\|run\|rm <id>` | Timed prompts delivered to this Session |
| `/rename <title>`, `/export [file]` | Set the Session title; save the transcript as Markdown |
| `/agents`, `/jobs [kill <id>]` | List subagents; list or stop background jobs |
| `/login`, `/login status`, `/logout` | Store, inspect, or remove the API key (hidden input) |
| `/image <path>`, `/image clear` | Stage a PNG, JPEG, WebP, or GIF for the next prompt; drop staged images |
| `/diff [n]` | List the files changed in the latest turn, or show the diff of file `n` |
| `/files [path]`, `/open <path> [line]` | List a directory; preview a text, PDF (needs `pdftotext`), or docx, pptx, xlsx file (needs `unzip`) as text, 200 lines at a time |
| `/stats`, `/outline`, `/trajectory [turn]`, `/team [on\|off]` | Session totals; first prompt and answer of every turn; timed event ledger; Agent Team task board |
| `/settings [entry]`, `/settings set <entry> <path> <value>`, `/settings unset <entry> <path>` | View or edit plugin settings live; secrets are refused (use `/login`) |
| `/mcp [add <name> <command…\|url>\|rm\|restart\|signout\|auth <name>]` | List, add, remove, restart, sign out of, or sign in to (prints the OAuth page to open) MCP servers |
| `/plugin add\|remove\|ls …` | Run a package-manager operation on this profile; restart to apply |
| `/feedback [up\|down [note]\|clear]`, `/quote [n]` | Rate the latest answer; quote an earlier message into the prompt |
| `/export log [file]` | Save the raw Session log as JSON lines |
| `/web <url>`, `/search <query>` | Fetch a page as text; search the web (uses the configured web providers) |
| `/shell` | Open an interactive shell in the working directory; `exit` returns to the app |
| `/skills [name]` | List the skills the model can load, or show one |
| `/deliverables` | List the files the model presented in this Session; preview one with `/open` |
| `/ref [search]` | Pick another Session and insert an `@` mention that gives the model a read-only snapshot of it |
| `/status`, `/plugins` | Show model, effort, permissions, directory, and key state; list loaded plugins (change them with `dsh plugin`) |
| `/clear`, `/session`, `/interrupt`, `/exit` | Clear the screen, print the Session id, interrupt, quit |

A line starting with `!` runs a shell command in the working directory with your own authority, outside the model and its sandbox; the output appears in the transcript only. Commands registered by other plugins, such as `/goal`, `/plan`, and `/compact`, run through the commands service and appear in completion and `/help`. The model's todo list shows above the prompt.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

| File | Role |
|---|---|
| [`cordis.patch.yml`](cordis.patch.yml) | Mounts the startup parser, `tool-ask-user`, file references, and the runner over `dsh-base`; disables configuration reload |
| [`src/startup.ts`](src/startup.ts) | Parses the prompt, `--resume`, and permission options into `tuiStartup` |
| [`src/index.ts`](src/index.ts) | Creates or resumes the Agent, answers approval and question requests, switches Sessions, wires commands |
| [`src/controller.ts`](src/controller.ts) | Framework-free transcript store folded from Session events and live stream frames; replay uses the same fold |
| [`src/input.ts`](src/input.ts) | Prompt buffer, completion detection, history |
| [`src/commands.ts`](src/commands.ts) | Built-in slash commands over a narrow host interface |
| [`src/ui.ts`](src/ui.ts) | Ink components |

The transcript is derived from the Session log, so a resumed Session shows the same history. Injected model context is not shown. Only one Agent is open at a time; switching Sessions flushes and releases the previous one.

-----

<a id="model-experience"></a>
## Model Experience

None, as the runner submits each prompt as an ordinary user message and the composed base rows and `tool-ask-user` own every prompt section and tool.

#### KV Cache effect

The runner adds nothing to the request prefix. Mounting `tool-ask-user` adds its schema when the Session starts, so it does not change the prefix during a Session; `/model` and `/effort` start a new request series, as in the Web app.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Not available: the interactive browser panel (`/web` shows a page as text), rendered Office and PDF previews (`/open` shows their text only), remote execution hosts and device hub, DeepSeek chat import, and the Web recommendation cards.
- `/model` lists models only when the provider advertises a catalog; otherwise use `/model <id>`.
- `--lang zh` translates the fixed interface text and the built-in command summaries; plugin command summaries, notices, and error messages stay English.

<a id="dev-note"></a>
### Dev Note

None.
