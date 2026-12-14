import { execFileSync } from 'node:child_process'
import { win32 } from 'node:path'

/** Build metadata is optional; query only the standard Git for Windows installations. */
export function windowsBuildRevision(root: string, env: NodeJS.ProcessEnv = process.env): string {
  const locations = new Map(Object.entries(env).map(([name, value]) => [name.toLowerCase(), value]))
  const roots = new Set(['programw6432', 'programfiles', 'programfiles(x86)'].map(name => locations.get(name)))
  for (const folder of roots) {
    if (!folder || !/^[a-z]:[\\/]/i.test(folder)) continue
    const git = win32.join(folder, 'Git', 'cmd', 'git.exe')
    const options = { cwd: root, encoding: 'utf8', timeout: 5000 } as const
    try {
      const revision = execFileSync(git, ['rev-parse', '--short', 'HEAD'], options).trim()
      if (!/^[a-f0-9]{4,64}$/i.test(revision)) continue
      const dirty = execFileSync(git, ['status', '--porcelain'], options).trim() !== ''
      return revision + (dirty ? '+未提交改动' : '')
    } catch {
      // The build still works from a source archive or without Git.
    }
  }
  return 'unknown'
}
