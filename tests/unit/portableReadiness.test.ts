import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { awaitPortableReadiness } from '../release-smoke/readiness'

async function fixture(format: (info: { app: string; port: number; dataDir: string; version: string; pid: number }) => unknown) {
  const dataDir = await mkdtemp(join(tmpdir(), 'xiumi-readiness-'))
  const server = createServer((req, res) => {
    if (req.url !== '/api/app/info') return res.writeHead(404).end()
    const address = server.address()
    if (!address || typeof address === 'string') return res.writeHead(503).end()
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(format({ app: 'xiumi-ai-studio', port: address.port, dataDir, version: 'test', pid: 1 })))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('missing test port')
  return { options: { port: address.port, version: 'test', dataDir }, async close() {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(dataDir, { recursive: true, force: true })
  } }
}

it('accepts the expected isolated listener without any console banner', async () => {
  const app = await fixture(info => info)
  try { await expect(awaitPortableReadiness({ ...app.options, signal: AbortSignal.timeout(1500) })).resolves.toBeUndefined() }
  finally { await app.close() }
})

it.each(['app', 'port', 'version', 'dataDir', 'pid'] as const)('rejects incorrect %s identity even if HTTP returns 200', async key => {
  const app = await fixture(info => ({ ...info, [key]: key === 'port' ? 1 : 'unrelated fixture' }))
  try { await expect(awaitPortableReadiness({ ...app.options, signal: AbortSignal.timeout(1500) })).rejects.toThrow('does not identify') }
  finally { await app.close() }
})

it('does not treat a child exit or aborted wait as readiness', async () => {
  const app = await fixture(info => info)
  try {
    const child = new AbortController()
    child.abort(new Error('child stopped'))
    await expect(awaitPortableReadiness({ ...app.options, signal: child.signal })).rejects.toThrow('child stopped')
  } finally { await app.close() }
})
