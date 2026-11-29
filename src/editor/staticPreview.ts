import type { Doc } from '../core/types'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}})
const unsupported = () => json({error: '静态演示预览：此操作需要本地服务，未向任何服务发送数据。'}, 501)

/** Ephemeral frontend fixture. Never reads or writes external data, storage, or credentials. */
export function createPreviewTransport() {
  const projects = new Map<string, Doc>()
  let revision = 0

  return async function previewRequest(url: string, init: RequestInit = {}) {
    init.signal?.throwIfAborted()
    const method = init.method ?? 'GET'
    if (method === 'GET') {
      if (url === '/api/projects') return json([...projects.values()].sort((a, b) => b.updatedAt - a.updatedAt).map(doc => ({
        id: doc.id, title: doc.title, updatedAt: doc.updatedAt, themeId: doc.themeId, blockCount: doc.blocks.length,
      })))
      if (['/api/assets', '/api/templates', '/api/components', '/api/themes'].includes(url)) return json([])
      if (url === '/api/ai/status') return json({enabled: false, provider: '', model: '', name: '预览模式', profileId: ''})
      if (url === '/api/settings/ai') return json({activeId: '', profiles: []})
      if (url === '/api/wechat/status') return json({configured: false, appid: ''})
    }

    const id = /^\/api\/projects\/([\w-]{1,64})$/.exec(url)?.[1]
    if (!id) return unsupported()
    if (method === 'GET') return projects.has(id) ? json(projects.get(id)) : json({error: '演示文稿不存在'}, 404)
    if (method === 'DELETE') {
      projects.delete(id)
      return json({ok: true})
    }
    if (method !== 'PUT' || typeof init.body !== 'string') return unsupported()
    const doc = JSON.parse(init.body) as Doc
    if (doc.id !== id || !Array.isArray(doc.blocks)) return json({error: '演示文稿无效'}, 400)
    const receipt = {updatedAt: Date.now(), revision: 'preview-' + ++revision}
    projects.set(id, {...doc, ...receipt})
    return json(receipt)
  }
}

export const previewRequest = createPreviewTransport()
