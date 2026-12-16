// @vitest-environment jsdom
import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseCopy } from '../../src/core/copy'
import { assemble, type Kit, type Placement } from '../../src/core/assemble'
import { createBlock } from '../../src/core/blocks'
import type { ImageRef } from '../../src/core/types'
import { BlockTuner, lockKeys } from '../../src/editor/BlockTuner'

vi.mock('../../src/editor/ComponentLibrary', () => ({ LazyPreview: () => null }))

let host: HTMLDivElement, root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const copy = parseCopy('# 测试推文\n\n一段正文')
const photos: ImageRef[] = Array.from({ length: 3 }, (_, i) => ({ src: `/media/photo-${i}.jpg`, width: 600, height: 400 }))
const placement = (layout?: Placement['layout'], count = 2): Placement => ({
  after: copy.items[0].id, photos: Array.from({ length: count }, (_, i) => i), layout,
})
const sideBySide = createBlock('photos', { count: 2 })
const kit: Kit = { img2lr: { role: 'img2lr', block: sideBySide, from: '双图模板' } }
const candidate = { key: 't:sample:1', role: 'img2lr' as const, block: sideBySide, from: '双图模板', label: '左右并排', theme: { themeId: 'minimal-magazine' } }
const second = { ...candidate, key: 'c:second', from: '组件库', label: '带图注' }
const by = <T extends HTMLElement = HTMLElement>(name: string, at: ParentNode = host) => {
  const el = at.querySelector<T>(`[data-testid="${name}"]`)
  if (!el) throw new Error(`Missing ${name}`)
  return el
}
async function mount(p: Placement, available: Kit = kit, props: Partial<ComponentProps<typeof BlockTuner>> = {}) {
  const placements = [p]
  const out = assemble(copy, available, photos, placements)
  const options: ComponentProps<typeof BlockTuner> = {
    doc: out.doc, trace: out.trace, placements, cands: [candidate, second], choice: { img2lr: candidate.key },
    kit: available, ratios: {}, locks: new Set(), busy: '', onRole: vi.fn(), onLayout: vi.fn(),
    onLock: vi.fn(), onShuffle: vi.fn(), ...props,
  }
  await act(async () => root.render(<BlockTuner {...options} />))
  return options
}
const change = (el: HTMLSelectElement, value: string) => act(() => {
  el.value = value
  el.dispatchEvent(new Event('change', { bubbles: true }))
})
const photoRow = () => by<HTMLSelectElement>('tune-layout').closest('li')!

it('shows the actual fallback layout after the previous template is removed', async () => {
  const options = await mount(placement('img2tb'))
  expect(options.trace.some(t => t.role === 'img2lr')).toBe(true)
  const select = by<HTMLSelectElement>('tune-layout')
  expect(select.value).toBe('img2lr')
  await change(select, 'singles')
  expect(options.onLayout).toHaveBeenCalledWith(0, 'singles')
  await mount(placement('img2tb'), {})
  expect(by<HTMLSelectElement>('tune-layout').value).toBe('singles')
})

it('represents an explicit partially fitting layout without losing the remaining image', async () => {
  const state = await mount(placement('img2lr', 3))
  const select = by<HTMLSelectElement>('tune-layout')
  expect(state.trace.filter(t => t.placement === 0).map(t => t.role)).toEqual(['img2lr', undefined])
  expect(select.value).toBe('img2lr')
  expect(select.selectedOptions[0].textContent).toContain('超出部分逐张排列')
})

it('switches by role, selects built-in styling, and locks both role and placement', async () => {
  const status = await mount(placement())
  const row = photoRow()
  act(() => by<HTMLButtonElement>('tune-next', row).click())
  expect(status.onRole).toHaveBeenCalledWith('img2lr', second.key)
  await change(by<HTMLSelectElement>('tune-module', row), 'builtin')
  expect(status.onRole).toHaveBeenLastCalledWith('img2lr', 'builtin')
  const keys = lockKeys({ role: 'img2lr', placement: 0 }, status.placements)
  expect(keys).toEqual(['role:img2lr', `place:${status.placements[0].after}|0,1`])
  act(() => by<HTMLButtonElement>('tune-lock', row).click())
  expect(status.onLock).toHaveBeenCalledWith(keys, true)
  act(() => by<HTMLButtonElement>('tune-shuffle').click())
  expect(status.onShuffle).toHaveBeenCalledOnce()
  const locked = await mount(placement(), kit, { locks: new Set(keys) })
  expect(by<HTMLSelectElement>('tune-layout').disabled).toBe(true)
  expect(by<HTMLSelectElement>('tune-module').disabled).toBe(true)
  expect(by('tune-lock').getAttribute('aria-pressed')).toBe('true')
  act(() => by<HTMLButtonElement>('tune-lock').click())
  expect(locked.onLock).toHaveBeenCalledWith(keys, false)
})

it('does not expose changes during retune or promise a nonexistent second candidate', async () => {
  await mount(placement(), kit, { cands: [candidate], busy: '调整中…' })
  for (const id of ['tune-module', 'tune-next', 'tune-layout', 'tune-lock', 'tune-shuffle']) {
    expect(by<HTMLButtonElement>(id).disabled, id).toBe(true)
  }
  await mount(placement(), kit, { cands: [candidate] })
  expect(by<HTMLButtonElement>('tune-next').disabled).toBe(true)
  expect(by<HTMLSelectElement>('tune-module').disabled).toBe(false)
  expect(lockKeys(undefined, [])).toEqual([])
  expect(lockKeys({ placement: 2 }, [placement()])).toEqual([])
})
