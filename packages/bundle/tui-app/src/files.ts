/**
 * Directory listing and text preview for the `/files` and `/open` commands.
 * The functions read the local filesystem with the user's own authority.
 * @module @deepseek-ai/dsh-tui/files
 */

import { execFile } from 'node:child_process'
import { open, readdir, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

/** Lines shown per `/open` page. */
export const PREVIEW_LINES = 200
/** Largest slice of a file read for one preview, in bytes. */
const PREVIEW_BYTES = 512 * 1024
/** Entries shown per `/files` listing. */
const LIST_LIMIT = 300

/**
 * Format a byte count for a listing.
 * @param bytes - size in bytes.
 * @returns a short size such as `12 B`, `3.4 KB`, or `1.2 MB`.
 */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/**
 * List one directory, directories first, each group sorted by name.
 * @param cwd - base for a relative `path`.
 * @param path - directory to list; empty means `cwd`.
 * @returns lines to show, headed by the resolved directory.
 * @throws Error when the path is not a readable directory.
 */
export async function listDirectory(cwd: string, path: string): Promise<string[]> {
  const dir = resolve(cwd, path)
  const entries = await readdir(dir, { withFileTypes: true })
  const rows = await Promise.all(entries.map(async (entry) => {
    const isDir = entry.isDirectory()
    const size = isDir ? undefined : (await stat(resolve(dir, entry.name)).catch(() => undefined))?.size
    return { name: entry.name, isDir, size }
  }))
  rows.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name))
  const shown = rows.slice(0, LIST_LIMIT).map((row) => {
    if (row.isDir) return `${row.name}/`
    const size = row.size === undefined ? '' : formatSize(row.size)
    return `${row.name.padEnd(40)} ${size}`.trimEnd()
  })
  const more = rows.length > LIST_LIMIT ? [`… ${rows.length - LIST_LIMIT} more entries`] : []
  return [`${dir}  (${rows.length} entries)`, ...shown, ...more]
}

/** Extensions that are neither text nor a document type {@link extractDocumentText} reads. */
const BINARY_EXTENSIONS = /\.(png|jpe?g|gif|webp|zip|gz|zst|tar|7z|exe|so|dylib|bin|doc|xls|ppt)$/i

/** Office Open XML members whose text runs are shown, by extension. */
const OFFICE_MEMBERS: Readonly<Record<string, string>> = { docx: 'word/document.xml', pptx: 'ppt/slides/slide*.xml', xlsx: 'xl/sharedStrings.xml' }

function run(command: string, args: readonly string[]): Promise<string> {
  return new Promise((resolveOutput, reject) => {
    execFile(command, [...args], { maxBuffer: PREVIEW_BYTES * 4, timeout: 30_000 }, (error, stdout) => {
      if (error === null) resolveOutput(stdout)
      else reject(new Error(error.code === 'ENOENT' ? `${command} is not installed` : error.message))
    })
  })
}

/**
 * Extract readable text from a PDF or an Office Open XML document with the system `pdftotext` or `unzip` tools.
 * @param file - absolute path.
 * @returns the text, or undefined when the extension is not a supported document type.
 * @throws Error when the extraction tool is missing or fails.
 */
export async function extractDocumentText(file: string): Promise<string | undefined> {
  const extension = /\.([a-z]+)$/i.exec(file)?.[1]?.toLowerCase() ?? ''
  if (extension === 'pdf') return run('pdftotext', ['-layout', file, '-'])
  const member = OFFICE_MEMBERS[extension]
  if (member === undefined) return undefined
  const xml = await run('unzip', ['-p', file, member])
  return xml.replace(/<\/(w:p|a:p|si|row)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * Read the first {@link PREVIEW_BYTES} of a file as UTF-8 text.
 * @param file - absolute path.
 * @param size - file size in bytes.
 * @returns the text.
 * @throws Error when the bytes contain NUL, so the file is not text.
 */
async function readHead(file: string, size: number): Promise<string> {
  const handle = await open(file, 'r')
  try {
    const buffer = Buffer.alloc(Math.min(size, PREVIEW_BYTES))
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    if (buffer.subarray(0, bytesRead).includes(0)) throw new Error(`${file} is not a text file (${formatSize(size)})`)
    return buffer.subarray(0, bytesRead).toString('utf8')
  } finally {
    await handle.close()
  }
}

/**
 * Show a page of a text, PDF, or Office document with line numbers.
 * @param cwd - base for a relative `path`.
 * @param path - file to preview.
 * @param start - first line to show, 1-based.
 * @returns lines to show, with a footer naming the next page when the file continues.
 * @throws Error when the path is a directory, unreadable, or not text.
 */
export async function previewFile(cwd: string, path: string, start: number): Promise<string[]> {
  const file = resolve(cwd, path)
  const info = await stat(file)
  if (info.isDirectory()) throw new Error(`${file} is a directory; use /files`)
  if (BINARY_EXTENSIONS.test(file)) throw new Error(`${file} is not a text file (${formatSize(info.size)})`)
  const text = await extractDocumentText(file) ?? await readHead(file, info.size)
  const lines = text.split('\n')
  const first = Math.max(1, start)
  if (first > lines.length) throw new Error(`${file} has ${lines.length} line(s)`)
  const page = lines.slice(first - 1, first - 1 + PREVIEW_LINES)
  const width = String(first + page.length - 1).length
  const rows = page.map((line, i) => `${String(first + i).padStart(width)}  ${line}`)
  const last = first + page.length - 1
  const truncated = info.size > PREVIEW_BYTES && last >= lines.length
  const footer = last < lines.length ? [`… showing ${first}-${last} of ${lines.length}; /open ${path} ${last + 1} for more`] : []
  return [`${file}  (${formatSize(info.size)})`, ...rows, ...footer, ...truncated ? ['… file is larger than the preview window'] : []]
}
