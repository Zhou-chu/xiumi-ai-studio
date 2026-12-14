import { expect, it } from 'vitest'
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
