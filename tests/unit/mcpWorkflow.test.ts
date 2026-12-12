import { afterEach, describe, expect, it, vi } from 'vitest'
import { handle } from '../../mcp/server'
import { textToRich } from '../../src/core/richtext'
import type { Doc } from '../../src/core/types'

const project: Doc = {
  id: 'notes-1', title: '校园活动', author: '', digest: '', themeId: 'tsinghua-purple',
  blocks: [{ id: 'paragraph-1', type: 'paragraph', props: { content: textToRich('会议记录'), align: 'left' } }],
  createdAt: 1, updatedAt: 2, revision: 'revision-1',
}
const rpc = (method: string, params?: unknown) => handle({ id: 7, jsonrpc: '2.0', method, params })
async function tool(name: string, args?: unknown) {
  const reply = await rpc('tools/call', { name, arguments: args })
  return reply.result.isError ? reply.result : JSON.parse(reply.result.content[0].text)
}
function fakeApi(handler: (path: string, req?: RequestInit) => Response | Promise<Response>) {
  const fetch = vi.fn(async (url: string, req?: RequestInit) => handler(new URL(url).pathname, req))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())

describe('MCP article workflow', () => {
  it('negotiates the requested version and lists unique documented tools', async () => {
    expect((await rpc('initialize', { protocolVersion: '2024-11-05' })).result.protocolVersion).toBe('2024-11-05')
    expect((await rpc('initialize', {})).result.protocolVersion).toBe('2025-06-18')
    expect((await rpc('ping')).result).toEqual({})
    expect(await handle({ method: 'notifications/initialized' })).toBeNull()
    expect((await rpc('resources/list')).result.resources).toEqual([])
    expect((await rpc('prompts/list')).result.prompts).toEqual([])
    const { tools } = (await rpc('tools/list')).result
    expect(new Set(tools.map((t: { name: string }) => t.name)).size).toBe(18)
    expect(tools.map((t: { name: string }) => t.name)).toEqual(expect.arrayContaining(['xiumi_apply_ops', 'xiumi_export_markdown']))
  })

  it('returns app status plus summary, full document and one block', async () => {
    fakeApi(path => Response.json(path === '/api/projects/notes-1' ? project : { ready: true }))
    expect(await tool('xiumi_status')).toMatchObject({ info: { ready: true }, ai: { ready: true }, wechat: { ready: true } })
    expect(await tool('xiumi_get_project', { id: project.id })).toMatchObject({ blockCount: 1, revision: project.revision, blocks: [{ id: 'paragraph-1', text: '会议记录' }] })
    expect(await tool('xiumi_get_project', { id: project.id, full: true })).toEqual(project)
    expect(await tool('xiumi_get_block', { project_id: project.id, block_id: 'paragraph-1' })).toEqual(project.blocks[0])
  })

  it('creates from Markdown and exposes the saved revision', async () => {
    let saved: Doc | undefined
    fakeApi((_path, req) => {
      expect(req?.method).toBe('PUT')
      saved = JSON.parse(String(req?.body))
      return Response.json({ updatedAt: 99, revision: 'server-accepted' })
    })
    const result = await tool('xiumi_create_project', { title: '校园活动通知', text: '# 校园活动\n\n## 日程\n\n会议记录' })
    expect(saved?.title).toBe('校园活动通知')
    expect(result.created).toMatchObject({ title: '校园活动通知', revision: 'server-accepted', updatedAt: 99 })
    expect(result.created.blockCount).toBeGreaterThan(0)
  })

  it('previews edits without writing; saves the same edit when requested', async () => {
    const fetch = fakeApi((_path, req) => req?.method === 'PUT' ? Response.json({ updatedAt: 99, revision: 'revision-2' }) : Response.json(project))
    const request = { project_id: project.id, revision: project.revision, ops: [{ op: 'setMeta', title: '新标题' }] }
    expect(await tool('xiumi_apply_ops', { ...request, dry_run: true })).toMatchObject({ applied: 1, dryRun: true, preview: { title: '新标题' } })
    expect(fetch.mock.calls.map(([, req]) => req?.method)).toEqual(['GET'])
    expect(await tool('xiumi_apply_ops', request)).toMatchObject({ applied: 1, dryRun: false, project: { title: '新标题', revision: 'revision-2' } })
    expect(fetch.mock.calls.map(([, req]) => req?.method)).toEqual(['GET', 'GET', 'PUT'])
    expect(JSON.parse(String(fetch.mock.calls[2]?.[1]?.body))).toMatchObject({ title: '新标题', revision: 'revision-1' })
  })

  it('exports HTML and Markdown from the ordinary saved article without invoking AI', async () => {
    const fetch = fakeApi(() => Response.json(project))
    expect((await tool('xiumi_compile', { project_id: project.id })).html).toContain('会议记录')
    expect(await tool('xiumi_compile', { project_id: project.id, images: 'local', include_html: false })).not.toHaveProperty('html')
    expect((await tool('xiumi_export_markdown', { project_id: project.id })).markdown).toContain('会议记录')
    expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(Array(3).fill('/api/projects/notes-1'))
  })
})
