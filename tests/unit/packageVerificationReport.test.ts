import { expect, it, vi } from 'vitest'
import { portableApiRequest, uploadPortableFixture } from '../../scripts/packageVerificationTransport'
import { portableApiUrl, verificationReportEntry } from '../../scripts/packageVerificationReport'

it.each(['/api/app/info', '/api/data/backup', '/api/projects/verify-reused', '/api/projects/verify-project/versions', '/api/assets/photo_1/crop', '/api/data/restore/token_1/apply'])(
  'keeps the expected verification route on the selected loopback port (%s)',
  path => expect(portableApiUrl('http://127.0.0.1:5391', path).href).toBe('http://127.0.0.1:5391' + path),
)

it('reports a wrong fixture origin and an unrecognized test route before requesting anything', () => {
  expect(() => portableApiUrl('http://localhost:5391', '/api/app/info')).toThrow('回环')
  expect(() => portableApiUrl('http://127.0.0.1:70000', '/api/app/info')).toThrow('端口')
  expect(() => portableApiUrl('http://127.0.0.1:5391', '/about')).toThrow('验证路由')
})

it('keeps a multi-line subprocess diagnostic in one report entry', () => {
  expect(verificationReportEntry({ name: '启动检查', ok: false, detail: '首行\r\n次行\t文件 [日志]' }))
    .toBe('- ❌ 启动检查：首行 次行 文件 \\[日志\\]')
  expect(verificationReportEntry({ name: '首次启动', ok: true })).toBe('- ✅ 首次启动')
})


it('bounds the verifier request and keeps the loopback fixture and redirect policy', async () => {
  const fetchFixture = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"saved":true}', { status: 200, headers: { 'content-type': 'application/json' } }))
  try {
    await expect(portableApiRequest('http://127.0.0.1:5390', '/api/projects/verify-project', { method: 'PUT', json: { title: '验收项目' } })).resolves.toEqual({ status: 200, data: { saved: true }, type: 'application/json' })
    const [url, init] = fetchFixture.mock.calls[0]
    expect(url.toString()).toBe('http://127.0.0.1:5390/api/projects/verify-project')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(new Headers(init?.headers).get('origin')).toBe('http://127.0.0.1:5390')
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json')
    expect(init).toMatchObject({ method: 'PUT', redirect: 'error', body: '{"title":"验收项目"}' })
  } finally { fetchFixture.mockRestore() }
})

it('honors a caller cancellation without attempting a second request', async () => {
  const parent = new AbortController()
  const fetchFixture = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    expect(init?.signal).toBeDefined()
    parent.abort(new Error('验证已取消'))
    throw init?.signal?.reason
  })
  try {
    await expect(portableApiRequest('http://127.0.0.1:5390', '/api/app/info', { signal: parent.signal })).rejects.toThrow('验证已取消')
    expect(fetchFixture).toHaveBeenCalledOnce()
  } finally { fetchFixture.mockRestore() }
})

it('keeps text diagnostics and can upload original fixture bytes or UTF-8 content', async () => {
  const fetchFixture = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('导入失败', { status: 422, headers: { 'content-type': 'text/plain' } }))
  try {
    for (const input of ['提纲', Buffer.from([0, 1, 255])]) {
      await expect(uploadPortableFixture('http://127.0.0.1:5390', '/api/import', 'file', '活动资料.txt', input, 'text/plain')).resolves.toEqual({ status: 422, data: '导入失败', type: 'text/plain' })
      const init = fetchFixture.mock.calls.at(-1)?.[1]
      const file = (init?.body as FormData).get('file') as File
      expect(file.name).toBe('活动资料.txt')
      expect(file.type).toBe('text/plain')
      expect(Buffer.from(await file.arrayBuffer())).toEqual(typeof input === 'string' ? Buffer.from(input) : input)
      expect(init?.method).toBe('POST')
    }
  } finally { fetchFixture.mockRestore() }
})


it('cannot hang on a stalled verifier response and still rejects unknown routes before fetch', async () => {
  const deadline = AbortSignal.abort(new DOMException('验收超时', 'TimeoutError'))
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline)
  const fetchFixture = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    if (init?.signal?.aborted) throw init.signal.reason
    throw new Error('验收没有设定截止时间')
  })
  try {
    await expect(portableApiRequest('http://127.0.0.1:5390', '/invalid')).rejects.toThrow('验证路由')
    expect(fetchFixture).not.toHaveBeenCalled()
    await expect(portableApiRequest('http://127.0.0.1:5390', '/api/app/info')).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(timeout).toHaveBeenCalledOnce()
    expect(timeout).toHaveBeenCalledWith(20_000)
    expect(fetchFixture).toHaveBeenCalledOnce()
  } finally {
    timeout.mockRestore()
    fetchFixture.mockRestore()
  }
})
