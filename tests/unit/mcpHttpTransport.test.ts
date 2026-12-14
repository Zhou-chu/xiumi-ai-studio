import { once } from 'node:events'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createMcpHttpServer } from '../../mcp/server'

let server: ReturnType<typeof createMcpHttpServer>
let base: string

beforeAll(async () => {
  server = createMcpHttpServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('MCP fixture port not assigned')
  base = 'http://127.0.0.1:' + address.port
})

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})

function post(path: string, data?: string) {
  return fetch(base + path, { method: 'POST', body: data, signal: AbortSignal.timeout(5000) })
}

it('advertises the same tool schemas through both local HTTP entry points', async () => {
  const catalog = await fetch(base + '/tools')
  const reply = await post('/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))
  expect(catalog.ok).toBe(true)
  expect(catalog.headers.get('content-type')).toContain('application/json')
  expect(reply.ok).toBe(true)
  const tools = await catalog.json()
  expect(tools).toContainEqual(expect.objectContaining({ name: 'xiumi_compile' }))
  expect((await reply.json()).result.tools).toEqual(tools)
})

it('negotiates a legacy client and preserves IDs in a batch that includes a notification', async () => {
  const events = [
    { jsonrpc: '2.0', id: 'hello', method: 'initialize', params: { protocolVersion: '2024-11-05' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 0, method: 'ping' },
  ]
  const reply = await post('/mcp', JSON.stringify(events))
  expect(reply.status).toBe(200)
  expect(await reply.json()).toMatchObject([
    { id: 'hello', result: { protocolVersion: '2024-11-05' } },
    { id: 0, result: {} },
  ])
})

it.each([false, true])('acknowledges an all-notification request without a JSON body (batch=%s)', async batch => {
  const message = { jsonrpc: '2.0', method: 'notifications/initialized' }
  const reply = await post('/mcp', JSON.stringify(batch ? [message] : message))
  expect(reply.status).toBe(202)
  expect(await reply.text()).toBe('')
})

it('supports a simple HTTP client reading the available themes without an editor profile', async () => {
  const reply = await post('/call/xiumi_list_themes')
  expect(reply.status).toBe(200)
  const text = (await reply.json()).content[0].text
  expect(JSON.parse(text)).toContainEqual(expect.objectContaining({ id: 'tsinghua-purple' }))
})

it('tells the client when a tool name is unknown and when a URL is not an MCP route', async () => {
  const call = await post('/call/xiumi_obsolete_tool', '{}')
  expect(call.status).toBe(400)
  expect(await call.json()).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('未知工具') }] })
  const method = await fetch(base + '/mcp')
  expect(method.status).toBe(404)
  expect((await method.json()).error).toContain('POST /mcp')
  const path = await post('/obsolete', '{}')
  expect(path.status).toBe(404)
  expect((await path.json()).error).toContain('未知接口')
})

it('distinguishes unfinished JSON from valid JSON without a request method', async () => {
  const unfinished = await post('/mcp', '{"jsonrpc":"2.0"')
  expect(unfinished.status).toBe(400)
  expect((await unfinished.json()).error).toContain('JSON 无法解析')
  const invalid = await post('/mcp', '{}')
  expect(invalid.status).toBe(200)
  expect(await invalid.json()).toMatchObject({ id: null, error: { code: -32600 } })
})
