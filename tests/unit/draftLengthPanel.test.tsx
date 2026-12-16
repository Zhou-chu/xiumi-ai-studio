// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createBlock } from '../../src/core/blocks'
import { textToRich } from '../../src/core/richtext'
import { DraftLengthPanel, draftLength, splitDoc } from '../../src/editor/DraftLength'
import { api } from '../../src/editor/api'
import { emptyDoc } from '../../src/editor/store'
import { byTest, cleanup, click, host, mount, setup, state } from './libraryToolbarHarness'

beforeEach(setup)
afterEach(cleanup)

const longDoc = () => ({
  ...emptyDoc(),
  title: '田野报告',
  blocks: [1, 2, 3].flatMap((chapter) => [
    createBlock('heading', { title: `第 ${chapter} 章` }),
    createBlock('paragraph', { content: textToRich('这里是用于草稿箱长度评估的正文。'.repeat(680)) }),
  ]),
})
const divide = async () => {
  await click(byTest('split-doc'))
  await act(async () => vi.advanceTimersByTimeAsync(31))
}

it('keeps the original article and retries only the unfinished split parts with the same IDs', async () => {
  const doc = longDoc()
  const save = vi.mocked(api.saveProject)
  save.mockReset().mockResolvedValue({ updatedAt: 1 }).mockResolvedValueOnce({ updatedAt: 1 }).mockRejectedValueOnce(new Error('磁盘暂不可写'))
  const update = vi.fn()
  window.addEventListener('projects-changed', update)
  try {
    await mount(<DraftLengthPanel doc={doc} slim={false} />)
    await divide()
    expect(save).toHaveBeenCalledTimes(2)
    const [first, second] = save.mock.calls.map(([part]) => part)
    expect(state().toast?.text).toContain('已保存 1 / 3 篇')
    expect(update).toHaveBeenCalledOnce()
    await divide()
    expect(save.mock.calls[2][0].id).toBe(second.id)
    expect(save.mock.calls.filter(([part]) => part.id === first.id)).toHaveLength(1)
    expect(save.mock.calls).toHaveLength(4)
    expect(state().toast?.text).toContain('已拆成 3 篇')
    expect(update).toHaveBeenCalledTimes(2)
    expect(doc.blocks).toHaveLength(6)
    expect(doc.title).toBe('田野报告')
  } finally {
    window.removeEventListener('projects-changed', update)
  }
})

it('does not save cancelled or unsplittable articles and explains the issue', async () => {
  vi.mocked(window.confirm).mockReturnValueOnce(false)
  await mount(<DraftLengthPanel doc={longDoc()} slim={false} />)
  await divide()
  expect(api.saveProject).not.toHaveBeenCalled()
  const tooLong = { ...emptyDoc(), blocks: [createBlock('paragraph', { content: textToRich('超过单块限制。'.repeat(3200)) })] }
  await mount(<DraftLengthPanel doc={tooLong} slim={false} />)
  await divide()
  expect(api.saveProject).not.toHaveBeenCalled()
  expect(state().toast?.text).toContain('第 1 个模块')
})

it('shows compact guidance and groups repeated modules in the expanded panel', async () => {
  const doc = longDoc()
  expect(draftLength(doc)).toBe(draftLength(doc))
  expect(splitDoc(doc).docs.map((part) => part.blocks.length)).toEqual([2, 2, 2])
  await mount(<DraftLengthPanel doc={doc} slim={false} compact />)
  expect(host.textContent).toContain('超过草稿箱接口上限')
  expect(byTest('split-doc')).toBeNull()
  await mount(<DraftLengthPanel doc={doc} slim={false} />)
  await click(byTest('find-heavy'))
  expect(byTest('heavy-module')?.textContent).toContain('×3')
})
