import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dispatchRpc, handle } from '../../mcp/server'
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
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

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

describe('MCP materials, versions and export', () => {
  it('matches saved assets by ID, uses the selected illustration, and creates an empty article without AI', async () => {
    const saved: Doc[] = []
    const fetch = fakeApi((path, req) => {
      if (path === '/api/assets') return Response.json([{ id: 'illustration', file: 'meeting.png', name: '活动照片', width: 80, height: 50 }])
      expect(req?.method).toBe('PUT')
      saved.push(JSON.parse(String(req?.body)))
      return Response.json({ updatedAt: 17, revision: 'stored' })
    })
    const blank = await tool('xiumi_create_project')
    expect(blank.created).toMatchObject({ title: '未命名推文', blockCount: 4 })
    expect(fetch.mock.calls).toHaveLength(1)
    await tool('xiumi_create_project', { text: '# 校园活动\n\n## 日程\n\n会议记录', image_asset_ids: ['illustration'] })
    expect(JSON.stringify(saved[1])).toContain('/media/meeting.png')
    expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).not.toContain('/api/ai/outline')
  })

  it('sends the current saved version with a default label and lists it again', async () => {
    const version = { id: 'v1', label: 'MCP 保存' }
    const fetch = fakeApi((path, req) => {
      if (path.endsWith('/versions')) {
        if (req?.method === 'POST') {
          expect(JSON.parse(String(req.body))).toEqual({ doc: project, label: 'MCP 保存' })
          return Response.json(version)
        }
        return Response.json([version])
      }
      return Response.json(project)
    })
    expect(await tool('xiumi_save_version', { project_id: project.id })).toEqual(version)
    expect(await tool('xiumi_list_versions', { project_id: project.id })).toEqual([version])
    expect(fetch.mock.calls.map(([, req]) => req?.method)).toEqual(['GET', 'POST', 'GET'])
  })

  it('embeds only the local picture bytes; preview points at the configured service', async () => {
    const withImage: Doc = {
      ...project,
      blocks: [...project.blocks, { id: 'photo', type: 'image', props: { image: { src: '/media/meeting.png', alt: '校园照片' }, variant: 'full', caption: '' } }],
    }
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0WQAAAAASUVORK5CYII=', 'base64')
    const fetch = fakeApi(path => path.startsWith('/media/') ? new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } }) : Response.json(withImage))
    const embed = await tool('xiumi_compile', { project_id: project.id })
    expect(embed.html).toContain('data:image/png;base64,' + png.toString('base64'))
    const local = await tool('xiumi_compile', { project_id: project.id, images: 'local' })
    const mediaUrl = fetch.mock.calls.find(([url]) => new URL(url).pathname.startsWith('/media/'))?.[0]
    expect(local.html).toContain(new URL('/media/meeting.png', mediaUrl).href)
    expect(fetch.mock.calls.filter(([url]) => new URL(url).pathname.startsWith('/media/'))).toHaveLength(1)
  })

  it('reports a missing illustration rather than returning a successful offline export', async () => {
    const withImage: Doc = { ...project, blocks: [{ id: 'photo', type: 'image', props: { image: { src: '/media/missing.png', alt: '' }, variant: 'full', caption: '' } }] }
    fakeApi(path => path.startsWith('/media/') ? new Response(null, { status: 404 }) : Response.json(withImage))
    expect(await tool('xiumi_compile', { project_id: project.id })).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('读取图片失败') }] })
  })

  it('keeps edits as proposals until accepted and writes only a new validated revision', async () => {
    const proposal = { ops: [{ op: 'setMeta', title: '建议标题' }], reply: '给标题加上活动主题' }
    const fetch = fakeApi((path, req) => {
      if (path === '/api/ai/edit') return Response.json(proposal)
      if (req?.method === 'PUT') {
        expect(JSON.parse(String(req.body))).toMatchObject({ title: '建议标题', revision: 'revision-1' })
        return Response.json({ updatedAt: 90, revision: 'revision-2' })
      }
      return Response.json(project)
    })
    const args = { project_id: project.id, instruction: '加上活动主题' }
    expect(await tool('xiumi_ai_edit', args)).toEqual({ proposal })
    expect(fetch.mock.calls.map(([, req]) => req?.method)).toEqual(['GET', 'POST'])
    expect(await tool('xiumi_ai_edit', { ...args, accept: true })).toMatchObject({ applied: 1, rejected: [], project: { title: '建议标题', revision: 'revision-2' } })
  })
})

describe('MCP client contracts and offline error states', () => {
  it.each([null, false, [], { id: 7 }, { id: 7, method: 42 }, { id: 7, method: '' }, { method: 'ping', jsonrpc: '1.0' }, { method: 'ping', id: {} }])('returns Invalid Request for an envelope without a valid method: %j', async input => {
    expect(await handle(input)).toMatchObject({ jsonrpc: '2.0', error: { code: -32600, message: expect.any(String) } })
  })

  it('preserves request order in mixed batches and emits no notification responses', async () => {
    const notice = { method: 'notifications/initialized' }
    expect(await dispatchRpc([])).toMatchObject({ id: null, error: { code: -32600 } })
    expect(await dispatchRpc([notice])).toEqual([])
    expect(await dispatchRpc([{ method: 'ping', id: 0 }, notice, { method: 'resources/list', id: 'read' }])).toEqual([
      { jsonrpc: '2.0', id: 0, result: {} },
      { jsonrpc: '2.0', id: 'read', result: { resources: [] } },
    ])
  })

  it('distinguishes unsupported methods, unavailable tools, and ordinary notifications', async () => {
    expect(await rpc('unknown')).toMatchObject({ id: 7, error: { code: -32601 } })
    expect(await handle({ method: 'notifications/initialized' })).toBeNull()
    expect(await tool('no_such_tool')).toMatchObject({ isError: true, content: [{ text: '未知工具 no_such_tool' }] })
  })

  it.each([
    ['xiumi_list_projects', '/api/projects'],
    ['xiumi_list_assets', '/api/assets'],
    ['xiumi_list_templates', '/api/templates'],
    ['xiumi_list_components', '/api/components'],
  ])('lists %s through its documented read-only route', async (name, route) => {
    const fetch = fakeApi(() => Response.json([]))
    expect(await tool(name)).toEqual([])
    expect(fetch.mock.calls.map(([url, req]) => [new URL(url).pathname, req?.method])).toEqual([[route, 'GET']])
  })

  it('lists actual built-in themes without requesting external services', async () => {
    const fetch = fakeApi(() => { throw new Error('Unexpected request') })
    expect(await tool('xiumi_list_themes')).toEqual(expect.arrayContaining([{ id: 'minimal-magazine', name: expect.any(String) }]))
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    [() => Promise.reject(new Error('local app restarting')), '连不上 Xiora AI Studio'],
    [() => Response.json({ error: '项目不存在' }, { status: 404 }), '404：项目不存在'],
    [() => new Response('正在重启', { status: 503 }), '503：正在重启'],
  ])('reports unavailable and HTTP errors honestly', async (response, detail) => {
    fakeApi(response)
    expect(await tool('xiumi_list_projects')).toMatchObject({ isError: true, content: [{ text: expect.stringContaining(detail) }] })
  })

  it('reports absent blocks, stale revisions, and invalid operations without writing', async () => {
    const fetch = fakeApi(() => Response.json(project))
    expect(await tool('xiumi_get_block', { project_id: project.id, block_id: 'removed' })).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('没有找到模块') }] })
    expect(await tool('xiumi_apply_ops', { project_id: project.id, revision: 'older', ops: [{ op: 'setMeta', title: '新标题' }] })).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('revision 不一致') }] })
    expect(await tool('xiumi_apply_ops', { project_id: project.id, ops: [{ op: 'move', id: 'removed', to: 0 }] })).toMatchObject({ applied: 0, rejected: [{ index: 0 }], preview: { title: project.title } })
    expect(fetch.mock.calls.map(([, req]) => req?.method)).toEqual(['GET', 'GET', 'GET'])
  })

  it('uploads a local synthetic image and writes a standalone HTML file only on request', async () => {
    const path = await mkdtemp(join(tmpdir(), 'xiora-mcp-'))
    try {
      const imagePath = join(path, '照片.png'), htmlPath = join(path, '稿件.html')
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0WQAAAAASUVORK5CYII=', 'base64')
      await writeFile(imagePath, png)
      const fetch = fakeApi(async (route, req) => {
        if (route === '/api/assets') {
          const body = req?.body as FormData
          const file = body.get('files') as File
          expect(file.name).toBe('照片.png')
          expect(Buffer.from(await file.arrayBuffer())).toEqual(png)
          return Response.json([{ id: 'synthetic' }])
        }
        return Response.json(project)
      })
      expect(await tool('xiumi_upload_asset', { file_path: imagePath })).toEqual([{ id: 'synthetic' }])
      expect(await tool('xiumi_upload_asset', { file_path: htmlPath })).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('只支持') }] })
      expect(await tool('xiumi_compile', { project_id: project.id, save_to: htmlPath, include_html: false })).toMatchObject({ savedTo: htmlPath })
      expect(await readFile(htmlPath, 'utf8')).toContain('会议记录')
      expect(fetch.mock.calls.map(([, req]) => req?.method)).toEqual(['POST', 'GET'])
    } finally { await rm(path, { recursive: true, force: true }) }
  })

  it('does not delete without explicit confirmation or publish when disabled', async () => {
    vi.stubEnv('XIUMI_MCP_ALLOW_PUBLISH', '0')
    vi.resetModules()
    const { handle: isolatedHandle } = await import('../../mcp/server')
    const ask = async (name: string) => (await isolatedHandle({ id: 7, method: 'tools/call', params: { name, arguments: { project_id: project.id } } })).result
    const fetch = fakeApi(() => { throw new Error('No request permitted') })
    expect(await ask('xiumi_delete_project')).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('需要明确确认') }] })
    expect(await ask('xiumi_wechat_push_draft')).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('已被禁用') }] })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('MCP assisted authoring and recovery', () => {
  it.each([[-1, 'minimal-magazine'], [99, 'tech-blue']] as const)('uses the available design nearest index %s and retains the normalized outline', async (designIndex, themeId) => {
    let saved: Doc | undefined
    const fetch = fakeApi((path, req) => {
      if (path === '/api/assets') return Response.json([{ id: 'illustration', file: 'meeting.png', name: '活动照片', width: 80, height: 50 }])
      if (path === '/api/ai/outline') {
        expect(JSON.parse(String(req?.body))).toEqual({ text: '# 原稿', imageNames: ['活动照片'] })
        return Response.json({ title: '整理后的活动', sections: [{ heading: '安排', paragraphs: ['上午会议。'] }] })
      }
      if (path === '/api/ai/design') {
        expect(JSON.parse(String(req?.body))).toMatchObject({ hint: '简明版式' })
        return Response.json({ designs: [{ type: { headingFont: 'serif' } }, { type: { headingFont: 'sans' } }] })
      }
      expect(req?.method).toBe('PUT')
      saved = JSON.parse(String(req?.body))
      return Response.json({ updatedAt: 120, revision: 'designed' })
    })
    const result = await tool('xiumi_create_project', { text: '# 原稿', use_ai: true, style_hint: '简明版式', design_index: designIndex, image_asset_ids: ['illustration', 'absent'] })
    expect(result.created).toMatchObject({ title: '整理后的活动', themeId, revision: 'designed' })
    expect(JSON.stringify(saved)).toContain('上午会议。')
    expect(fetch.mock.calls.map(([url, req]) => [new URL(url).pathname, req?.method])).toEqual([
      ['/api/assets', 'GET'], ['/api/ai/outline', 'POST'], ['/api/ai/design', 'POST'], [expect.stringContaining('/api/projects/'), 'PUT'],
    ])
  })

  it('falls back to the original draft and local layout for incomplete successful design responses', async () => {
    let saved: Doc | undefined
    fakeApi((path, req) => {
      if (path.startsWith('/api/ai/')) return Response.json({})
      saved = JSON.parse(String(req?.body))
      return Response.json({ updatedAt: 100, revision: 'fallback' })
    })
    const result = await tool('xiumi_create_project', { text: '# 活动纪要\n\n## 会后安排\n\n现场志愿者收尾。', use_ai: true })
    expect(result.created).toMatchObject({ title: '活动纪要', revision: 'fallback' })
    expect(JSON.stringify(saved)).toContain('现场志愿者收尾。')
  })

  it('does not save a project when assisted outlining is temporarily unavailable', async () => {
    const fetch = fakeApi(() => Response.json({ error: '服务重启中' }, { status: 503 }))
    expect(await tool('xiumi_create_project', { text: '# 原稿', use_ai: true })).toMatchObject({
      isError: true, content: [{ text: expect.stringContaining('503：服务重启中') }],
    })
    expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/api/ai/outline'])
  })

  it.each([
    [[], undefined],
    [[{ op: 'move', id: 'missing', to: 0 }], 0],
  ] as const)('does not save accepted editing proposals with no applicable operations: %j', async (ops, invalidIndex) => {
    const fetch = fakeApi(path => Response.json(path.endsWith('/edit') ? { ops, reply: '没有可应用的改动' } : project))
    const response = await tool('xiumi_ai_edit', { project_id: project.id, instruction: '调整模块', selected_id: 'paragraph-1', accept: true })
    expect(response).toMatchObject({ applied: 0, rejected: invalidIndex === undefined ? [] : [{ index: invalidIndex }], reply: '没有可应用的改动' })
    expect(response).not.toHaveProperty('project')
    expect(fetch.mock.calls.map(([, req]) => req?.method)).toEqual(['GET', 'POST'])
    expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toMatchObject({ selectedId: 'paragraph-1' })
  })

  it('keeps the descriptive label of a named version', async () => {
    const version = { id: 'v2', label: '修改前的稿件' }
    const fetch = fakeApi((_path, req) => req?.method === 'POST' ? Response.json(version) : Response.json(project))
    expect(await tool('xiumi_save_version', { project_id: project.id, label: version.label })).toEqual(version)
    expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual({ doc: project, label: version.label })
  })
})

describe('offline MCP export when local image delivery is interrupted', () => {
  const withImage: Doc = {
    ...project,
    blocks: [{ id: 'photo', type: 'image', props: { image: { src: '/media/meeting.jpg', alt: '活动现场' }, variant: 'full', caption: '' } }],
  }

  it.each(['before response headers', 'while downloading the response body'] as const)('reports the affected photo and never writes partial HTML when interrupted %s', async phase => {
    const directory = await mkdtemp(join(tmpdir(), 'xiora-mcp-export-'))
    const destination = join(directory, 'existing.html')
    const original = 'keep the last successful export'
    const networkError = new DOMException('The request was aborted', 'TimeoutError')
    let signal: AbortSignal | null | undefined
    try {
      await writeFile(destination, original)
      fakeApi((route, options) => {
        if (!route.startsWith('/media/')) return Response.json(withImage)
        signal = options?.signal
        if (phase === 'before response headers') return Promise.reject(networkError)
        const image = new Response(new Uint8Array([1, 2, 3]))
        Object.defineProperty(image, 'arrayBuffer', { value: () => Promise.reject(networkError) })
        return image
      })
      const result = await tool('xiumi_compile', { project_id: project.id, save_to: destination })
      expect(result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('读取图片失败 /media/meeting.jpg') }] })
      expect(signal).toBeInstanceOf(AbortSignal)
      await expect(readFile(destination, 'utf8')).resolves.toBe(original)
    } finally { await rm(directory, { recursive: true, force: true }) }
  })

  it('retains the fallback MIME type if the local service returns image bytes without a media type', async () => {
    fakeApi(route => route.startsWith('/media/') ? new Response(new Uint8Array([1, 2, 3])) : Response.json(withImage))
    const result = await tool('xiumi_compile', { project_id: project.id })
    expect(result.html).toContain('data:image/jpeg;base64,AQID')
  })
})
