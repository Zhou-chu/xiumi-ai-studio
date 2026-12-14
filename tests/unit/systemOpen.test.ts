import { EventEmitter } from 'node:events'
import { spawn } from 'node:child_process'
import { beforeEach, expect, it, vi } from 'vitest'
import { requestSystemOpen } from '../../server/systemOpen'

vi.mock('node:child_process', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:child_process')>(),
  spawn: vi.fn(),
}))

const run = vi.mocked(spawn)
function child(result: 'spawn' | 'error') {
  const emitter = new EventEmitter()
  const unref = vi.fn()
  run.mockImplementationOnce(() => {
    queueMicrotask(() => result === 'spawn' ? emitter.emit('spawn') : emitter.emit('error', new Error('desktop unavailable')))
    return Object.assign(emitter, { unref }) as unknown as ReturnType<typeof spawn>
  })
  return unref
}

beforeEach(() => run.mockReset())

it.each([
  ['win32', 'browser', 'http://127.0.0.1:5174/', 'D:\\Windows\\System32\\rundll32.exe', ['url.dll,FileProtocolHandler', 'http://127.0.0.1:5174/']],
  ['win32', 'folder', 'D:\\资料 文件', 'D:\\Windows\\explorer.exe', ['D:\\资料 文件']],
  ['win32', 'text', 'D:\\资料 文件\\.env', 'D:\\Windows\\System32\\notepad.exe', ['D:\\资料 文件\\.env']],
  ['darwin', 'browser', 'http://127.0.0.1:5174/', '/usr/bin/open', ['http://127.0.0.1:5174/']],
  ['darwin', 'folder', '/资料 文件', '/usr/bin/open', ['/资料 文件']],
  ['darwin', 'text', '/资料 文件/.env', '/usr/bin/open', ['-e', '/资料 文件/.env']],
  ['linux', 'browser', 'http://127.0.0.1:5174/', '/usr/bin/xdg-open', ['http://127.0.0.1:5174/']],
] as const)('uses the system application for %s %s and keeps the path in one argument', async (platform, kind, value, executable, args) => {
  const unref = child('spawn')
  const pending = requestSystemOpen(kind, value, platform, { SystemRoot: 'D:\\Windows' })
  expect(run).toHaveBeenCalledWith(executable, args, expect.objectContaining({ stdio: 'ignore', detached: true }))
  expect(unref).not.toHaveBeenCalled()
  await expect(pending).resolves.toBe(true)
  expect(unref).toHaveBeenCalledOnce()
})

it('returns false for an unavailable desktop application, without propagating the child error', async () => {
  const unref = child('error')
  await expect(requestSystemOpen('folder', '/资料', 'darwin')).resolves.toBe(false)
  expect(unref).not.toHaveBeenCalled()
})

it.each([['win32', {}], ['win32', { SYSTEMROOT: 'Windows' }], ['linux', {}]] as const)(
  'returns false when no supported folder handler can be resolved on %s',
  async (platform, env) => {
    await expect(requestSystemOpen('folder', '/资料', platform, env)).resolves.toBe(false)
    expect(run).not.toHaveBeenCalled()
  },
)

it('does not report success when starting the desktop helper throws immediately', async () => {
  run.mockImplementationOnce(() => { throw new Error('desktop application unavailable') })
  await expect(requestSystemOpen('browser', 'http://127.0.0.1:5174/', 'darwin')).resolves.toBe(false)
})
