import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, isAbsolute, join, relative, sep, win32 } from 'node:path'

/** Resolve the Windows native manifest from the unpacked app's copy of Sharp. */
export function sharpNativePackage(root: string): string {
  const unpacked = realpathSync(root)
  function within(file: string): string {
    const resolved = realpathSync(file)
    const path = relative(unpacked, resolved)
    if (path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) {
      throw new Error('Runtime dependency is outside unpacked root')
    }
    return resolved
  }
  const sharp = within(join(unpacked, 'app', 'node_modules', 'sharp', 'package.json'))
  const name = '@img/sharp-win32-x64'
  const manifest = within(createRequire(sharp).resolve(`${name}/package`))
  if (basename(manifest) !== 'package.json' || JSON.parse(readFileSync(manifest, 'utf8')).name !== name) {
    throw new Error('Unexpected native runtime package')
  }
  return manifest
}


const systemTools = {
  powershell: ['WindowsPowerShell', 'v1.0', 'powershell.exe'],
  tasklist: ['tasklist.exe'],
  netstat: ['netstat.exe'],
  taskkill: ['taskkill.exe'],
} as const

/** The verifier calls the installed Windows tools, not programs found on PATH. */
export function windowsSystemTool(tool: keyof typeof systemTools, env: NodeJS.ProcessEnv = process.env): string {
  const root = Object.entries(env).find(([name]) => name.toLowerCase() === 'systemroot')?.[1]
  if (!root || !/^[a-z]:[\\/]/i.test(root)) throw new Error('A drive-qualified Windows SystemRoot is required')
  return win32.join(root, 'System32', ...systemTools[tool])
}

export function windowsPowerShellOptions(command: string, variables: Record<string, string>, original: NodeJS.ProcessEnv = process.env) {
  const env = Object.fromEntries(Object.entries({ ...original, ...variables }).filter(([name]) => name.toLowerCase() !== 'psmodulepath'))
  return {
    executable: windowsSystemTool('powershell', original),
    args: ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference = 'Stop'; " + command],
    env,
  }
}
