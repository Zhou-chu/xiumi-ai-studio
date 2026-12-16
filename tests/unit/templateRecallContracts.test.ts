// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { createBlock } from '../../src/core/blocks'
import { makeDraft, type LibraryComponent } from '../../src/core/components'
import { sanitizeMemory, type TemplateMemory } from '../../src/core/templateMemory'
import type { Template } from '../../src/editor/api'
import type { Candidate } from '../../src/editor/KitPicker'
import { recallKit, templateOfKey } from '../../src/editor/kitRecall'

const paragraph = { ...createBlock('paragraph', {}), id: 'caption' }
const picture = { ...createBlock('html', { html: '<section><img src="https://example.invalid/photo.jpg" width="640" height="400"></section>', label: '照片' }), id: 'photo' }
const template = (kit?: TemplateMemory['kit']): Template => ({
  id: 'campus', name: '校园活动', createdAt: 0, blocks: [paragraph, picture],
  roles: { caption: 'body', photo: 'img1' }, memory: kit ? { kit } : undefined,
})
const component: LibraryComponent = {
  ...makeDraft({
    name: '活动引言', role: 'quote', block: createBlock('quote', {}),
    source: { kind: 'other', url: '', title: '', account: '' }, via: 'block', attested: true,
  }),
  id: 'quote-a', schema: 1, rev: 1, createdAt: 0, updatedAt: 0,
}
const candidate = (key: string, role: Candidate['role']): Candidate => ({ key, role, from: '模板', label: '示例', block: paragraph, theme: { themeId: 'minimal-magazine' } })

it('restores only known saved choices and leaves a current manual decision unchanged', () => {
  const t = template({ h1: 'builtin', h2: 'builtin', other: 'builtin', quote: 'none', body: 'block:deleted', h3: 'malformed' })
  Object.assign(t.memory!.kit!, { bogus: 'none', ending: '' })
  expect(sanitizeMemory(t.memory)).toEqual({ kit: { h1: 'builtin', h2: 'builtin', other: 'builtin', quote: 'none', body: 'block:deleted' } })
  const result = recallKit(t, [], [], role => role === 'h1')
  expect(result.choice).toEqual({ h2: 'b:h2', quote: 'none' })
  expect(result.roles).toEqual(['h2', 'quote'])
  expect(result.extra).toEqual([expect.objectContaining({ role: 'h2', key: 'b:h2' })])
  expect(recallKit(template(), [], [])).toEqual({ choice: {}, extra: [], roles: [] })
})

it('reuses owned template and component candidates without duplicating them', () => {
  const cands = [candidate('t:campus:caption', 'h1'), candidate('t:campus:caption', 'body'),
    candidate('t:campus:frame', 'img1'), candidate('c:quote-a', 'quote')]
  const result = recallKit(template({ body: 'block:caption', img1: 'frame', quote: 'comp:quote-a', h2: 'frame' }), cands, [component])
  expect(result).toEqual({ choice: { body: 't:campus:caption', img1: 't:campus:frame', quote: 'c:quote-a' }, extra: [], roles: ['body', 'img1', 'quote'] })
})

it('rebuilds repurposed blocks and frames and skips deleted components and frames', () => {
  const result = recallKit(template({ h2: 'block:caption', img1: 'frame:1', img2lr: 'frame:99', quote: 'comp:quote-a', ending: 'comp:deleted' }), [], [component])
  expect(result.choice).toEqual({ h2: 'x:h2:t:campus:caption', img1: 'x:img1:t:campus:frame1', quote: 'x:quote:c:quote-a' })
  expect(result.extra.map(entry => [entry.key, entry.role])).toEqual(Object.entries(result.choice).map(([role, key]) => [key, role]))
  expect(result.extra[1].block.props).toMatchObject({ html: expect.stringContaining('photo.jpg') })
  expect(result.extra[2].block).toBe(component.block)
  expect(result.extra.map(entry => templateOfKey(entry.key))).toEqual(['campus', 'campus', undefined])
  expect(templateOfKey('t:campus:frame')).toBe('campus')
  expect(templateOfKey(undefined)).toBeUndefined()
})
