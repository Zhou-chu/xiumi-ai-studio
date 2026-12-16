import { spawn } from 'node:child_process'
import { win32 } from 'node:path'

type OpenKind = 'browser' | 'folder' | 'text'

/** Hand an existing app-selected target to the OS without shell or PATH lookup. */
export async function requestSystemOpen(
  kind: OpenKind,
  value: string,
  platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  let executable: string
  let args = [value]
  if (platform === 'win32') {
    const root = Object.entries(env).find(([name]) => name.toLowerCase() === 'systemroot')?.[1]
    if (!root || !/^[a-z]:[\\/]/i.test(root)) return false
    if (kind === 'folder') executable = win32.join(root, 'explorer.exe')
    else if (kind === 'text') executable = win32.join(root, 'System32', 'notepad.exe')
    else {
      executable = win32.join(root, 'System32', 'rundll32.exe')
      args = ['url.dll,FileProtocolHandler', value]
    }
  } else if (platform === 'darwin') {
    executable = '/usr/bin/open'
    if (kind === 'text') args = ['-e', value]
  } else if (kind === 'browser') executable = '/usr/bin/xdg-open'
  else return false

  // A missing helper must leave the editor running and let the caller show the path.
  return new Promise<boolean>(resolve => {
    try {
      const child = spawn(executable, args, { detached: true, stdio: 'ignore', windowsHide: platform === 'win32' && kind === 'browser' })
      child.once('error', () => resolve(false))
      child.once('spawn', () => {
        child.unref()
        resolve(true)
      })
    } catch {
      resolve(false)
    }
  })
}
