/** Text renderings of fetched pages and search results. */

import { describe, expect, it } from 'vitest'
import { formatPage, formatSearch } from '../src/web.ts'

describe('formatPage', () => {
  it('strips tags and scripts from HTML and notes truncation', () => {
    const lines = formatPage({
      url: 'https://x.test/', statusCode: 200, truncated: true,
      body: { kind: 'html', content: '<html><script>alert(1)</script><p>Hello</p></html>' },
    })
    expect(lines[0]).toBe('https://x.test/  (HTTP 200)')
    expect(lines[1]).toBe('Hello')
    expect(lines.at(-1)).toContain('truncated')
  })

  it('shows only the first lines of a long text page', () => {
    const lines = formatPage({
      url: 'u', statusCode: 404, truncated: false,
      body: { kind: 'text', content: Array.from({ length: 200 }, (_, i) => `l${i}`).join('\n') },
    })
    expect(lines).toHaveLength(152)
    expect(lines.at(-1)).toBe('… 50 more line(s) not shown')
  })
})

describe('formatSearch', () => {
  it('numbers sources and keeps the provider answer', () => {
    expect(formatSearch('Answer', [{ url: 'https://a.test', title: 'A', snippet: 'about a' }, { url: 'https://b.test' }])).toEqual([
      'Answer', '', '1. A', '   https://a.test', '   about a', '2. https://b.test', '   https://b.test',
    ])
    expect(formatSearch(undefined, [])).toEqual(['No results.'])
  })
})
