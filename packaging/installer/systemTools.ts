import { win32 } from 'node:path'

/** Resolve Windows' own installer tools without searching the working directory or PATH. */
export function installerSystemTools(env: NodeJS.ProcessEnv = process.env) {
  const root = Object.entries(env).find(([key]) => key.toLowerCase() === 'systemroot')?.[1]
  if (!root || !/^[a-z]:[\\/]/i.test(root)) throw new Error('无法定位 Windows 系统目录')
  const system = win32.join(root, 'System32')
  return {
    powershell: win32.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    registry: win32.join(system, 'reg.exe'),
  }
}
