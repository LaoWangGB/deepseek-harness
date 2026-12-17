/** Directory listing and text preview. */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { extractDocumentText, formatSize, listDirectory, PREVIEW_LINES, previewFile } from '../src/files.ts'

let dir = ''
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'tui-files-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

describe('listDirectory', () => {
  it('lists directories before files and shows sizes', async () => {
    await mkdir(join(dir, 'sub'))
    await writeFile(join(dir, 'b.txt'), 'hello')
    await writeFile(join(dir, 'a.txt'), 'x'.repeat(2048))
    const lines = await listDirectory(dir, '')
    expect(lines[0]).toContain('(3 entries)')
    expect(lines[1]).toBe('sub/')
    expect(lines[2]).toContain('a.txt')
    expect(lines[2]).toContain('2.0 KB')
    expect(lines[3]).toContain('5 B')
  })

  it('rejects a missing directory', async () => {
    await expect(listDirectory(dir, 'nope')).rejects.toThrow()
  })
})

describe('previewFile', () => {
  it('numbers lines and pages long files', async () => {
    await writeFile(join(dir, 'long.txt'), Array.from({ length: PREVIEW_LINES + 5 }, (_, i) => `line ${i + 1}`).join('\n'))
    const first = await previewFile(dir, 'long.txt', 1)
    expect(first[1]).toMatch(/^ {0,2}1 {2}line 1$/)
    expect(first.at(-1)).toContain(`/open long.txt ${PREVIEW_LINES + 1} for more`)
    const second = await previewFile(dir, 'long.txt', PREVIEW_LINES + 1)
    expect(second.at(-1)).toContain(`line ${PREVIEW_LINES + 5}`)
  })

  it('refuses directories, binary content, binary extensions, and out-of-range lines', async () => {
    await mkdir(join(dir, 'd'))
    await writeFile(join(dir, 'z.dat'), Buffer.from([1, 0, 2]))
    await writeFile(join(dir, 'x.zip'), 'x')
    await writeFile(join(dir, 'one.txt'), 'a\nb')
    await expect(previewFile(dir, 'd', 1)).rejects.toThrow('is a directory')
    await expect(previewFile(dir, 'z.dat', 1)).rejects.toThrow('not a text file')
    await expect(previewFile(dir, 'x.zip', 1)).rejects.toThrow('not a text file')
    await expect(previewFile(dir, 'one.txt', 9)).rejects.toThrow('2 line(s)')
  })
})

describe('extractDocumentText', () => {
  it('ignores other extensions and names a missing document tool', async () => {
    expect(await extractDocumentText('/x/a.txt')).toBeUndefined()
    await writeFile(join(dir, 'bad.docx'), 'not a zip')
    await expect(extractDocumentText(join(dir, 'bad.docx'))).rejects.toThrow()
  })
})

describe('formatSize', () => {
  it('scales units', () => {
    expect(formatSize(10)).toBe('10 B')
    expect(formatSize(1536)).toBe('1.5 KB')
    expect(formatSize(3 * 1024 * 1024)).toBe('3.0 MB')
  })
})
