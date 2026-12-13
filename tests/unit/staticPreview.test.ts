import { describe, expect, it } from 'vitest'
import { createPreviewTransport } from '../../src/editor/staticPreview'

const sample = { id: 'draft', title: '演示', author: '', digest: '', themeId: 'tsinghua-purple', blocks: [], createdAt: 1, updatedAt: 1 }
const put = (body: unknown) => ({ method: 'PUT', body: JSON.stringify(body) })

describe('isolated static preview', () => {
  it('saves and reads a draft within one transport only', async () => {
    const first = createPreviewTransport(), second = createPreviewTransport()
    expect(await (await first('/api/projects')).json()).toEqual([])
    const receipt = await (await first('/api/projects/draft', put(sample))).json()
    expect(receipt.revision).toBe('preview-1')
    expect(await (await first('/api/projects')).json()).toEqual([{id: 'draft', title: '演示', updatedAt: receipt.updatedAt, themeId: 'tsinghua-purple', blockCount: 0}])
    expect(await (await first('/api/projects/draft')).json()).toMatchObject({...sample, updatedAt: receipt.updatedAt, revision: receipt.revision})
    expect(await (await second('/api/projects')).json()).toEqual([])
  })
  it('reports unavailable external features without forwarding requests', async () => {
    const transport = createPreviewTransport()
    expect(await (await transport('/api/ai/status')).json()).toMatchObject({enabled: false})
    expect(await (await transport('/api/wechat/status')).json()).toMatchObject({configured: false})
    for (const url of ['/api/settings/ai', '/api/ai/edit', '/api/wechat/draft', '/api/assets', '/api/article/fetch']) {
      const response = await transport(url, {method: 'POST', body: '{}'})
      expect(response.status).toBe(501)
      expect(await response.json()).toMatchObject({error: expect.stringContaining('预览')})
    }
  })
})

it('rejects missing or mismatched draft IDs and supports undoing a temporary save by deletion', async () => {
  const transport = createPreviewTransport()
  const path = '/api/projects/draft'
  expect((await transport(path)).status).toBe(404)
  expect((await transport(path, put({ ...sample, id: 'different' }))).status).toBe(400)
  expect((await transport(path, put({ ...sample, blocks: null }))).status).toBe(400)
  expect((await transport(path, { method: 'PUT', body: new FormData() })).status).toBe(501)
  expect((await transport(path, { method: 'PATCH' })).status).toBe(501)
  expect((await transport(path, put(sample))).status).toBe(200)
  expect(await (await transport(path, { method: 'DELETE' })).json()).toEqual({ ok: true })
  expect((await transport(path)).status).toBe(404)
  const controller = new AbortController()
  controller.abort()
  await expect(transport(path, { ...put(sample), signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  expect(await (await transport('/api/projects')).json()).toEqual([])
})
