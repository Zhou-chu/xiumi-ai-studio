// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, type AppInfo, type MergePlanView } from '../../src/editor/api'
import { DataModal } from '../../src/editor/DataModal'
import ProjectBackupModal from '../../src/editor/ProjectBackupModal'
import * as backup from '../../src/editor/projectBackup'
import { useStore } from '../../src/editor/store'
import { button, byTest, cleanup, click, host, input, mount, setup, state } from './libraryToolbarHarness'

const info: AppInfo = { app: 'xiumi', version: '0.1.0', packaged: false, port: 3000, dataDir: 'data',
  envFile: 'fixture.env', envExists: true, logDir: 'logs', canQuit: false, canOpenFolder: true }

beforeEach(setup)
afterEach(cleanup)

it('shows a local folder path when the desktop could not open it and reports a failed configuration action', async () => {
  vi.spyOn(api, 'wechatStatus').mockRejectedValueOnce(new Error('仅本地模拟'))
  const open = vi.spyOn(api, 'openFolder').mockResolvedValueOnce({ opened: true, path: 'data' })
    .mockResolvedValueOnce({ opened: false, path: 'local/logs' }).mockRejectedValueOnce(null)
  await mount(<DataModal info={info} onClose={vi.fn()} />)
  expect(host.textContent).toContain('未配置。')
  expect(host.textContent).toContain('可以写在项目根目录的 .env')
  await click(button('打开数据文件夹'))
  await click(button('打开日志文件夹'))
  expect(state().toast?.text).toBe('位置：local/logs')
  await click(button('打开配置文件'))
  expect(state().toast?.text).toBe('操作失败，请重试。')
  expect(open.mock.calls).toEqual([['data'], ['logs'], ['env']])
})

it('shows an empty file plan with retained configuration and can cancel it without writes', async () => {
  vi.spyOn(api, 'wechatStatus').mockResolvedValue({ configured: true, appid: 'fixture' })
  const plan: MergePlanView = { source: 'fixture', target: 'data', ignored: 0,
    counts: { projects: { add: 0, skip: 0, label: '项目' } },
    ai: { add: [], skip: ['原模型'], withKeys: false }, env: { source: 'source.env', target: 'fixture.env', action: 'exists' } }
  const preview = vi.spyOn(api, 'migratePreview').mockResolvedValue({ plan })
  const apply = vi.spyOn(api, 'migrateApply')
  await mount(<DataModal info={null} onClose={vi.fn()} />)
  expect(byTest('data-dir')?.textContent).toBe('读取中…')
  expect(host.textContent).toContain('已配置。')
  expect((byTest('legacy-preview') as HTMLButtonElement).disabled).toBe(true)
  await input(byTest('legacy-path'), 'D:/旧版')
  await click(byTest('legacy-preview'))
  expect(preview).toHaveBeenCalledWith('D:/旧版')
  expect(byTest('merge-plan')?.textContent).toContain('没有可导入的')
  expect(byTest('merge-plan')?.textContent).toContain('新增 无；已有 原模型')
  expect(byTest('merge-plan')?.textContent).toContain('本机已有，保留本机版本')
  await click(button('取消'))
  expect(byTest('merge-plan')).toBeNull()
  expect(apply).not.toHaveBeenCalled()
})

it('does not write on empty ZIP selection and explains settings without keys before explicit restore', async () => {
  vi.spyOn(api, 'wechatStatus').mockResolvedValue({ configured: false, appid: '' })
  const plan: MergePlanView = { source: 'fixture.zip', target: 'data', ignored: 0,
    counts: {}, ai: { add: ['新模型'], skip: [], withKeys: false }, env: null }
  const upload = vi.spyOn(api, 'restoreUpload').mockResolvedValue({ token: 'fixture', plan })
  const apply = vi.spyOn(api, 'restoreApply').mockResolvedValue({ copied: 1, skipped: 0, aiAdded: 1, envCopied: true })
  await mount(<DataModal info={{ ...info, canOpenFolder: false }} onClose={vi.fn()} />)
  expect(host.textContent).not.toContain('打开数据文件夹')
  const field = byTest('restore-file')!
  async function select(files: File[]) {
    await act(async () => {
      Object.defineProperty(field, 'files', { configurable: true, value: files })
      field.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }
  await select([])
  expect(upload).not.toHaveBeenCalled()
  await select([new File(['fixture'], 'fixture.zip')])
  expect(byTest('merge-plan')?.textContent).toContain('不含密钥，导入后需重新填写')
  expect(apply).not.toHaveBeenCalled()
  await click(button('取消'))
  expect(byTest('restore-apply')).toBeNull()
  await select([new File(['fixture'], 'fixture.zip')])
  await click(byTest('restore-apply'))
  expect(apply).toHaveBeenCalledExactlyOnceWith('fixture')
  expect(byTest('merge-result')?.textContent).toContain('已复制公众号配置（重启后生效）')
})

it('asks before downloading a full backup that would omit unsaved changes', async () => {
  vi.spyOn(api, 'wechatStatus').mockResolvedValue({ configured: false, appid: '' })
  vi.mocked(api.saveProject).mockRejectedValue(new Error('保存失败'))
  vi.mocked(window.confirm).mockReturnValueOnce(false).mockReturnValueOnce(true)
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.getAttribute('href')).toBe('/api/data/backup')
    expect(this.isConnected).toBe(true)
  })
  await mount(<DataModal info={info} onClose={vi.fn()} />)
  await click(byTest('download-backup'))
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('不会包含最近没有保存的修改'))
  expect(download).not.toHaveBeenCalled()
  await click(byTest('download-backup'))
  expect(download).toHaveBeenCalledOnce()
  expect(document.querySelector('a[href="/api/data/backup"]')).toBeNull()
})

it('does not download a project ZIP if writing the current project fails', async () => {
  const create = vi.spyOn(backup, 'createProjectBackup')
  useStore.setState({ saveStatus: 'dirty' })
  vi.mocked(api.saveProject).mockRejectedValueOnce(new Error('无法写入'))
  await mount(<ProjectBackupModal onClose={vi.fn()} />)
  await click(button('下载 ZIP 备份'))
  expect(create).not.toHaveBeenCalled()
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('尚未保存')
})

it('downloads and releases a ZIP after success, and displays builder errors before retrying', async () => {
  const create = vi.spyOn(backup, 'createProjectBackup').mockRejectedValueOnce('unknown')
    .mockRejectedValueOnce(new Error('素材缺失')).mockResolvedValueOnce(new ArrayBuffer(4))
  useStore.setState({ saveStatus: 'saved' })
  const make = vi.fn(() => 'blob:fixture'), release = vi.fn()
  class TestURL extends URL { static createObjectURL = make; static revokeObjectURL = release }
  vi.stubGlobal('URL', TestURL)
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toMatch(/^xiumi-projects-\d{4}-\d{2}-\d{2}\.zip$/)
    expect(this.href).toBe('blob:fixture')
  })
  await mount(<ProjectBackupModal onClose={vi.fn()} />)
  await click(button('下载 ZIP 备份'))
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('未能生成备份。')
  await click(button('下载 ZIP 备份'))
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('素材缺失')
  await click(button('下载 ZIP 备份'))
  expect(create).toHaveBeenCalledTimes(3)
  expect(make.mock.calls).toHaveLength(1)
  expect(clicked).toHaveBeenCalledOnce()
  expect(host.querySelector('[role="alert"]')).toBeNull()
  await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
  expect(release).toHaveBeenCalledWith('blob:fixture')
})

it('suppresses project ZIP delivery if the user dismisses it while generating', async () => {
  const close = vi.fn()
  let resolve!: (value: ArrayBuffer) => void
  const create = vi.spyOn(backup, 'createProjectBackup').mockReturnValue(new Promise(r => { resolve = r }))
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  useStore.setState({ saveStatus: 'saved' })
  await mount(<ProjectBackupModal onClose={close} />)
  await click(button('下载 ZIP 备份'))
  expect(button('正在生成备份…').hasAttribute('disabled')).toBe(true)
  await click(button('关闭'))
  await act(async () => { resolve(new ArrayBuffer(4)) })
  expect(close).toHaveBeenCalledOnce()
  expect(create).toHaveBeenCalledOnce()
  expect(clicked).not.toHaveBeenCalled()
})
