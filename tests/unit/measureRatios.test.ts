// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createBlock } from '../../src/core/blocks'
import { measureRatios } from '../../src/editor/measureRatios'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('does not change a completed ratio result when an image arrives after its timeout', async () => {
  vi.useFakeTimers()
  const images: Array<{ src: string; onload: (() => void) | null; onerror: (() => void) | null }> = []
  vi.stubGlobal('Image', class {
    src = ''
    naturalWidth = 800
    naturalHeight = 600
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    constructor() { images.push(this) }
  })
  const pending = measureRatios([createBlock('html', {
    html: '<img src="/media/ratio-quick.png"><img src="/media/ratio-late.png">',
  })])
  expect(images.map(img => img.src)).toEqual(['/media/ratio-quick.png', '/media/ratio-late.png'])
  const stale = images[1].onload
  images[0].onload?.()
  await vi.advanceTimersByTimeAsync(6000)
  const result = await pending
  expect(result).toEqual({ '/media/ratio-quick.png': 0.75 })
  stale?.()
  expect(result).toEqual({ '/media/ratio-quick.png': 0.75 })
  expect(images[1].onload).toBeNull()
  expect(images[1].onerror).toBeNull()
})
