import { expect, it } from 'vitest'
import { installerSystemTools } from '../../packaging/installer/systemTools'

it.each([
  [{ SystemRoot: 'C:\\Windows' }, 'C:\\Windows'],
  [{ SYSTEMROOT: 'D:\\Windows Workstation\\' }, 'D:\\Windows Workstation'],
])('resolves all installer commands from the Windows installation drive', (env, root) => {
  expect(installerSystemTools(env)).toEqual({
    powershell: root + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    registry: root + '\\System32\\reg.exe',
  })
})

it.each([{}, { SystemRoot: 'Windows' }, { SystemRoot: 'C:Windows' }])(
  'fails clearly rather than looking in the working directory or the user PATH', env => {
    expect(() => installerSystemTools(env)).toThrow('无法定位 Windows 系统目录')
  },
)
