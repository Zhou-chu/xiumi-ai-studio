import { execFileSync } from 'node:child_process'
import { basename, isAbsolute } from 'node:path'

type Options = { cwd: string; maxBuffer?: number } & (
  { encoding: 'utf8'; stdio?: never } | { encoding?: never; stdio: 'inherit' }
)

/** Reuse the pnpm executable that launched this package script, not another PATH entry. */
export function runPackagingPnpm(args: string[], options: Options, env: NodeJS.ProcessEnv = process.env) {
  const cli = env.npm_execpath
  if (!cli || !isAbsolute(cli)) throw new Error('请使用 pnpm 运行打包脚本（缺少 pnpm CLI 绝对路径）')
  const name = basename(cli).toLowerCase()
  if (name === 'pnpm.exe') return execFileSync(cli, args, options)
  if (['pnpm.cjs', 'pnpm.js', 'pnpm.mjs'].includes(name)) return execFileSync(process.execPath, [cli, ...args], options)
  throw new Error('请使用 pnpm 运行打包脚本（当前入口不是 pnpm CLI）')
}
