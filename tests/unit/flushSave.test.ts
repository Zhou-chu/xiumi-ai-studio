// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, ApiError } from '../../src/editor/api'
import { emptyDoc, flushSave, useStore } from '../../src/editor/store'

type Receipt = Awaited<ReturnType<typeof api.saveProject>>
beforeEach(() => { vi.useFakeTimers(); useStore.getState().load({ ...emptyDoc(), revision: 'v1' }) })
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks() })

it('finishes the latest edit before backup, even if an earlier save was pending', async () => {
  let finish!: (receipt: Receipt) => void
  const save = vi.spyOn(api, 'saveProject')
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockResolvedValue({ updatedAt: 2, revision: 'v3' })
  const flushing = flushSave()
  useStore.getState().setDocFields({ title: '保存期间的新编辑' })
  finish({ updatedAt: 1, revision: 'v2' })
  await expect(flushing).resolves.toBeUndefined()
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[1][0]).toMatchObject({ title: '保存期间的新编辑', revision: 'v2' })
  expect(useStore.getState().saveStatus).toBe('saved')
})

it('rejects if project generation changes, even when the document ID stays the same', async () => {
  let finish!: (receipt: Receipt) => void
  const save = vi.spyOn(api, 'saveProject')
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockResolvedValue({ updatedAt: 2, revision: 'unexpected' })
  const flushing = flushSave()
  const original = useStore.getState().doc
  useStore.getState().load({ ...original, title: '刚刚载入的其他版本', revision: 'v9' })
  finish({ updatedAt: 1, revision: 'v2' })
  await expect(flushing).rejects.toThrow('当前稿件已切换')
  expect(save).toHaveBeenCalledTimes(1)
  expect(useStore.getState().savedRevision).toBe('v9')
})

it('retains unsaved edits and surfaces a conflict or storage failure immediately', async () => {
  const save = vi.spyOn(api, 'saveProject').mockRejectedValueOnce(new Error('磁盘空间不足'))
    .mockRejectedValueOnce(new ApiError('稿件已有更新', 409))
  useStore.getState().setDocFields({ title: '不能丢的稿件' })
  await expect(flushSave()).rejects.toThrow('磁盘空间不足')
  await expect(flushSave()).rejects.toThrow('稿件已有更新')
  await expect(flushSave()).rejects.toThrow('稿件已有更新')
  expect(save).toHaveBeenCalledTimes(2)
  expect(useStore.getState().doc.title).toBe('不能丢的稿件')
})

it('stops promptly if edits keep arriving during every save', async () => {
  let attempt = 0
  const save = vi.spyOn(api, 'saveProject').mockImplementation(async () => {
    useStore.getState().setDocFields({ title: '编辑' + ++attempt })
    return { updatedAt: attempt, revision: 'saved-' + attempt }
  })
  await expect(flushSave()).rejects.toThrow('内容仍在变化')
  expect(save).toHaveBeenCalledTimes(5)
  expect(useStore.getState().saveStatus).toBe('dirty')
})
