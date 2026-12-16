import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

let root: string
let server: Server
let origin: string

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'xiora-template-http-'))
  vi.stubEnv('XIUMI_DATA_DIR', root)
  vi.stubEnv('XIUMI_SKIP_ENV_FILES', '1')
  const { createApp } = await import('../../server/app')
  server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Temporary HTTP port missing')
  origin = 'http://127.0.0.1:' + address.port
})

afterAll(async () => {
  try {
    if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    if (root) await rm(root, { recursive: true, force: true })
  } finally {
    vi.unstubAllEnvs()
  }
})

async function request(path: string, method = 'GET', value?: unknown) {
  const response = await fetch(origin + path, {
    method, signal: AbortSignal.timeout(5000),
    ...(value === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) }),
  })
  return { status: response.status, body: await response.json() }
}

async function template(name: string) {
  const { status, body } = await request('/api/templates', 'POST', {
    name, blocks: [{ id: 'heading', type: 'heading' }, { id: 'text', type: 'paragraph' }],
    themeId: 'tsinghua-purple', themeOverrides: { color: '#222222' },
  })
  expect(status).toBe(200)
  return `/api/templates/${body.id as string}`
}

it.each(['h1', [['h1']], true, 3])('rejects a malformed roles update and retains the existing template: %j', async roles => {
  const path = await template('活动纪要')
  const initial = { roles: { heading: 'h1', text: 'body' }, memory: { kit: { h1: 'block:heading' } } }
  expect(await request(path, 'PUT', initial)).toMatchObject({ status: 200, body: initial })
  expect(await request(path, 'PUT', { name: '未保存的新名称', roles })).toMatchObject({ status: 400, body: { error: expect.stringContaining('模块名称') } })
  const read = await request('/api/templates')
  expect(read.body).toContainEqual(expect.objectContaining({ id: path.split('/').at(-1), name: '活动纪要', ...initial }))
})

it('round-trips role choices and sample preferences through rename, reuse and explicit clear', async () => {
  const path = await template('出访模板')
  const memory = { kit: { h1: 'block:heading' }, samples: { heading: 'clear', text: 'keep' } }
  const saved = await request(path, 'PUT', {
    name: '   能源合作纪要   ', roles: { heading: 'h1', text: 'body', missing: 'h2' },
    memory: { kit: { ...memory.kit, unknown: 'none', body: 'invalid-mode' }, samples: { ...memory.samples, missing: 'invalid' } },
  })
  expect(saved).toMatchObject({ status: 200, body: { name: '能源合作纪要', memory } })
  expect(saved.body.roles).toEqual({ heading: 'h1', text: 'body' })
  expect(saved.body.memory).toEqual(memory)
  const renamed = await request(path, 'PUT', { name: '差旅活动模板' })
  expect(renamed.body).toMatchObject({ name: '差旅活动模板', roles: saved.body.roles, memory, themeOverrides: { color: '#222222' } })
  expect((await request(path, 'PUT', { roles: null })).body.roles).toEqual(saved.body.roles)
  const cleared = await request(path, 'PUT', { roles: {}, memory: null })
  expect(cleared.body.roles).toEqual({})
  expect(cleared.body).not.toHaveProperty('memory')
  expect((await request('/api/templates')).body).toContainEqual(cleared.body)
})

const fp = (n: number) => n.toString(16).padStart(16, '0')
const route = '/api/role-memory'
const memoryFile = () => join(root, 'role-memory.json')

it('carries corrected role names between requests without recording invalid choices', async () => {
  await rm(memoryFile(), { force: true })
  expect(await request(route)).toEqual({ status: 200, body: {} })
  const [heading, body, ignored] = [fp(7), fp(8), fp(9)]
  expect((await request(route, 'PUT', { set: { [heading]: 'h1', [body]: 'body', [ignored]: 'not-a-role', malformed: 'h2' } })).body)
    .toEqual({ [heading]: 'h1', [body]: 'body' })
  const changed = await request(route, 'PUT', { set: { [heading]: 'h2' }, remove: [body, 9, 'malformed'] })
  expect(changed.body).toEqual({ [heading]: 'h2' })
  expect(await request(route)).toEqual(changed)
  expect((await request(route, 'PUT', { set: 'not a mapping', remove: 'not a list' })).body).toEqual(changed.body)
})

it('limits role memory to 2000 entries while retaining newer template decisions', async () => {
  const stored = Object.fromEntries(Array.from({ length: 2000 }, (_, index) => [fp(index), { role: 'body', at: index }]))
  await writeFile(memoryFile(), JSON.stringify(stored))
  const result = await request(route, 'PUT', { set: { [fp(2000)]: 'h1', [fp(2001)]: 'h2' } })
  expect(result.status).toBe(200)
  expect(Object.keys(result.body)).toHaveLength(2000)
  expect(result.body).not.toHaveProperty(fp(0))
  expect(result.body).not.toHaveProperty(fp(1))
  expect(result.body).toMatchObject({ [fp(2)]: 'body', [fp(1999)]: 'body', [fp(2000)]: 'h1', [fp(2001)]: 'h2' })
  expect(await request(route)).toEqual(result)
})

it('leaves a damaged role-memory document intact and reports how to recover', async () => {
  for (const invalid of ['null', '42', '[]']) {
    await writeFile(memoryFile(), invalid)
    expect(await request(route)).toEqual({ status: 200, body: {} })
    const result = await request(route, 'PUT', { set: { [fp(7)]: 'h1' } })
    expect(result).toMatchObject({ status: 500, body: { error: expect.stringContaining('role-memory.json') } })
    expect(await readFile(memoryFile(), 'utf8')).toBe(invalid)
  }
})
