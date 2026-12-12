// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, type AppInfo, type MergePlanView } from '../../src/editor/api'
import { Toolbar } from '../../src/editor/Toolbar'
import { button, byTest, cleanup, click, host, mount, setup, state } from './libraryToolbarHarness'

const appInfo = { app: 'xiumi', version: '0.1.0', packaged: true, port: 3000, dataDir: 'data', envFile: '.env',
  envExists: false, logDir: 'logs', canQuit: true, canOpenFolder: true } satisfies AppInfo
beforeEach(() => {
  setup()
  vi.spyOn(api, 'appInfo').mockResolvedValue(appInfo)
  vi.spyOn(api, 'wechatStatus').mockResolvedValue({ configured: false, appid: '' })
})
afterEach(cleanup)

it('preserves project backup and previews a full ZIP before asking for confirmation', async () => {
  const plan: MergePlanView = { source: 'backup', target: 'data', ignored: 0,
    counts: { projects: { add: 1, skip: 1, label: '项目' } }, ai: { add: [], skip: [], withKeys: false }, env: null }
  const apply = vi.spyOn(api, 'restoreApply').mockResolvedValue({ copied: 1, skipped: 1, aiAdded: 0, envCopied: false })
  const upload = vi.spyOn(api, 'restoreUpload').mockResolvedValue({ token: 'preview-1', plan })
  await mount(<Toolbar />)
  expect(button('项目和素材备份')).toBeTruthy()
  await click(byTest('open-data'))
  expect(host.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('数据与备份')
  const field = byTest('restore-file') as HTMLInputElement
  const file = new File(['fixture'], 'backup.zip', { type: 'application/zip' })
  await act(async () => {
    Object.defineProperty(field, 'files', { configurable: true, value: [file] })
    field.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(upload).toHaveBeenCalledWith(file)
  expect(apply).not.toHaveBeenCalled()
  expect(byTest('merge-plan')?.textContent).toContain('保留本机版本')
  await click(byTest('restore-apply'))
  expect(apply).toHaveBeenCalledOnce()
  expect(apply).toHaveBeenCalledWith('preview-1')
  expect(byTest('merge-result')?.textContent).toContain('已导入 1 个文件')
})

it('leaves the app open on save failure and retries save before requesting quit', async () => {
  const save = vi.mocked(api.saveProject).mockRejectedValueOnce(new Error('磁盘空间不足'))
  const quit = vi.spyOn(api, 'quit').mockResolvedValue({ ok: true })
  await mount(<Toolbar />)
  await click(button('保存并退出程序'))
  expect(quit).not.toHaveBeenCalled()
  expect(state().toast?.text).toContain('磁盘空间不足')
  await click(button('保存并退出程序'))
  expect(quit).toHaveBeenCalledOnce()
  expect(save.mock.invocationCallOrder[1]).toBeLessThan(quit.mock.invocationCallOrder[0])
})

it('does not offer quit in normal web mode', async () => {
  vi.mocked(api.appInfo).mockResolvedValue({ ...appInfo, packaged: false, canQuit: false })
  await mount(<Toolbar />)
  expect(host.textContent).not.toContain('保存并退出程序')
  expect(byTest('open-data')).toBeTruthy()
})
