import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { findRunning, listenOnFreePort, probe } from '../../server/launcher'
import { APP_ID } from '../../server/paths'

function close(server: Server) {
  server.closeAllConnections()
  return new Promise<void>(resolve => server.close(() => resolve()))
}

it('keeps an unrelated listener running and binds the fallback to loopback only', async () => {
  const old = createServer((_req, res) => res.end('existing service'))
  const launcher = createServer((_req, res) => res.end('new editor'))
  try {
    await listenOnFreePort(old, [0])
    const address = old.address()
    if (!address || typeof address === 'string') throw new Error('Fixture port missing')
    await expect(listenOnFreePort(launcher, [address.port])).rejects.toMatchObject({ code: 'NO_PORT' })
    await expect(listenOnFreePort(launcher, [address.port, 0])).resolves.toBe(0)
    expect(launcher.address()).toMatchObject({ address: '127.0.0.1' })
    const response = await fetch('http://127.0.0.1:' + address.port, { signal: AbortSignal.timeout(3000) })
    expect(await response.text()).toBe('existing service')
    expect(launcher.listenerCount('error')).toBe(0)
  } finally {
    await Promise.all([close(old), close(launcher)])
  }
})

it('only recognizes the editor application identity at its local status route', async () => {
  const server = createServer()
  let kind: 'not-found' | 'plain' | 'other' | 'editor' = 'not-found'
  const info = { app: APP_ID, dataDir: 'C:/测试 数据', pid: 1 }
  server.on('request', (req, res) => {
    expect(req.url).toBe('/api/app/info')
    if (kind === 'not-found') return res.writeHead(404).end()
    if (kind === 'plain') return res.end('Starting')
    return res.end(JSON.stringify({ ...info, app: kind === 'editor' ? APP_ID : 'another-local-app' }))
  })
  try {
    await listenOnFreePort(server, [0])
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Fixture port missing')
    for (const value of ['not-found', 'plain', 'other'] as const) {
      kind = value
      await expect(probe(address.port)).resolves.toBeNull()
    }
    kind = 'editor'
    await expect(probe(address.port)).resolves.toEqual(info)
  } finally {
    await close(server)
  }
})

it('reuses the recorded port only for the same profile, even when the path differs in case', async () => {
  const data = await mkdtemp(join(tmpdir(), 'xiora-launcher-'))
  try {
    const runtime = join(data, 'runtime.json')
    await writeFile(runtime, JSON.stringify({ port: 6401 }))
    const ask = vi.fn(async (port: number) => port === 6401
      ? { dataDir: data.toUpperCase() } : { dataDir: 'another profile' })
    await expect(findRunning(data, [6400], ask)).resolves.toBe(6401)
    expect(ask.mock.calls).toEqual([[6401, 600]])
    await writeFile(runtime, 'unfinished launch')
    ask.mockClear()
    await expect(findRunning(data, [6400], ask)).resolves.toBeNull()
    expect(ask.mock.calls).toEqual([[6400, 600]])
  } finally {
    await rm(data, { recursive: true, force: true })
  }
})
