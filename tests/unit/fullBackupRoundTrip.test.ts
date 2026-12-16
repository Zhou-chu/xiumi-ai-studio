import { once } from 'node:events'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'
import sharp from 'sharp'
import { expect, it, vi } from 'vitest'

it('backs up and previews real files before additive restore without secrets or lost edits', async () => {
  const data = await mkdtemp(join(tmpdir(), 'xiumi-restore-http-'))
  vi.stubEnv('XIUMI_DATA_DIR', data)
  vi.stubEnv('XIUMI_SKIP_ENV_FILES', '1')
  const { createApp } = await import('../../server/app')
  const quit = vi.fn()
  const server = createApp({ onQuit: quit }).listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('no fixture port')
    const origin = 'http://127.0.0.1:' + address.port
    const request = (path: string, options?: RequestInit) => fetch(origin + path, {
      ...options, signal: AbortSignal.timeout(5000),
    })
    const body = (value: unknown) => ({ body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } })
    const create = (id: string, title: string, revision?: string) =>
      request('/api/projects/' + id, { method: 'PUT', ...body({ title, blocks: [], ...(revision ? { revision } : {}) }) })
    expect((await request('/api/app/info').then(r => r.json())).dataDir).toBe(data)
    const local = await create('local', '备份前的本机稿')
    expect(local.ok).toBe(true)
    const firstRevision = (await local.json()).revision
    expect((await create('imported', '等待恢复的稿件')).ok).toBe(true)
    await writeFile(join(data, '.env'), 'WECHAT_APPSECRET=synthetic-test-value\n')
    await writeFile(join(data, 'settings.json'), JSON.stringify({
      ai: { profiles: [{ id: 'test-profile', name: '合成配置', apiKey: 'synthetic-private-key' }] },
    }))
    const backup = await request('/api/data/backup')
    expect(backup.ok).toBe(true)
    expect(backup.headers.get('content-type')).toContain('application/zip')
    const bytes = await backup.arrayBuffer()
    const entries = unzipSync(new Uint8Array(bytes))
    expect(Object.keys(entries)).toEqual(expect.arrayContaining(['projects/local.json', 'projects/imported.json']))
    expect(entries['.env']).toBeUndefined()
    const settings = JSON.parse(new TextDecoder().decode(entries['settings.json']))
    expect(settings.ai.profiles).toEqual([{ id: 'test-profile', name: '合成配置', apiKey: '' }])
    expect((await request('/api/projects/imported', { method: 'DELETE' })).ok).toBe(true)
    const changed = await create('local', '备份后继续编辑', firstRevision)
    expect(changed.ok).toBe(true)
    const revised = (await changed.json()).revision
    expect((await request('/api/data/restore', { method: 'POST', body: new FormData() })).status).toBe(400)
    for (const [manifest, expected] of [
      ['not JSON', '这不是 Xiora AI Studio 导出的备份文件'],
      [JSON.stringify({ app: 'other-application' }), '这不是 Xiora AI Studio 导出的备份文件'],
    ]) {
      const invalid = new FormData()
      const archive = zipSync({ 'xiumi-backup.json': strToU8(manifest), 'projects/imported.json': entries['projects/imported.json'] })
      invalid.set('file', new Blob([Uint8Array.from(archive)], { type: 'application/zip' }), 'other.zip')
      const rejected = await request('/api/data/restore', { method: 'POST', body: invalid })
      expect(rejected.status).toBe(400)
      expect(await rejected.json()).toEqual({ error: expected })
      expect(await readdir(join(data, 'tmp'))).toEqual([])
      expect((await request('/api/projects/imported')).status).toBe(404)
    }
    const upload = new FormData()
    upload.set('file', new Blob([bytes], { type: 'application/zip' }), 'fixture.zip')
    const preview = await request('/api/data/restore', { method: 'POST', body: upload })
    expect(preview.ok).toBe(true)
    const { token } = await preview.json()
    expect(typeof token).toBe('string')
    expect((await request('/api/projects/imported')).status).toBe(404)
    const start = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start + 3_600_001)
    try {
      const expired = await request('/api/data/restore/' + token + '/apply', { method: 'POST' })
      expect(expired.status).toBe(404)
      expect(await expired.json()).toMatchObject({ error: expect.stringContaining('重新选择备份文件') })
      expect((await request('/api/projects/imported')).status).toBe(404)
      expect(await readdir(join(data, 'tmp'))).not.toContain(`restore-${token}`)
    } finally {
      clock.mockRestore()
    }
    const abandoned = await request('/api/data/restore', { method: 'POST', body: upload })
    expect(abandoned.ok).toBe(true)
    const { token: abandonedToken } = await abandoned.json()
    const elapsed = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 3_600_000)
    try {
      const nextPreview = await request('/api/data/restore', { method: 'POST', body: upload })
      expect(nextPreview.ok).toBe(true)
      const { token: nextToken } = await nextPreview.json()
      expect(nextToken).not.toBe(abandonedToken)
      expect(await readdir(join(data, 'tmp'))).toEqual([`restore-${nextToken}`])
    } finally {
      elapsed.mockRestore()
    }
    const refreshed = await request('/api/data/restore', { method: 'POST', body: upload })
    expect(refreshed.ok).toBe(true)
    const { token: freshToken } = await refreshed.json()
    expect(freshToken).not.toBe(token)
    const apply = await request('/api/data/restore/' + freshToken + '/apply', { method: 'POST' })
    expect(apply.ok).toBe(true)
    const preserved = await request('/api/projects/local').then(r => r.json())
    expect(preserved).toMatchObject({ title: '备份后继续编辑', revision: revised })
    expect((await request('/api/projects/imported').then(r => r.json())).title).toBe('等待恢复的稿件')
    expect((await request('/api/data/restore/' + freshToken + '/apply', { method: 'POST' })).status).toBe(404)

    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#264653' } }).png().toBuffer()
    const glyph = 'data:image/png;base64,' + png.toString('base64')
    const glyphs = await request('/api/replay/glyphs', { method: 'POST', ...body({ images: [glyph] }) })
    expect(glyphs.ok).toBe(true)
    const image = await request((await glyphs.json())[glyph])
    expect(image.headers.get('content-type')).toContain('image/png')
    expect((await image.arrayBuffer()).byteLength).toBeGreaterThan(0)

    const stopped = await request('/api/app/quit', { method: 'POST' })
    expect(stopped.ok).toBe(true)
    await vi.waitFor(() => expect(quit).toHaveBeenCalledTimes(1))
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    vi.unstubAllEnvs()
    await rm(data, { recursive: true, force: true })
  }
})
