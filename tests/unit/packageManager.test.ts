import { execFileSync } from 'node:child_process'
import { expect, it, vi } from 'vitest'
import { runPackagingPnpm } from '../../scripts/packageManager'

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }))

it('runs the same pnpm script via Node with argument boundaries, including paths with spaces', () => {
  const cli = process.platform === 'win32' ? 'D:\\Build Tools\\pnpm.cjs' : '/Build Tools/pnpm.cjs'
  const args = ['licenses', 'list', '--prod', '--json']
  vi.mocked(execFileSync).mockReturnValueOnce('{"MIT":[]}')
  expect(runPackagingPnpm(args, { cwd: process.cwd(), encoding: 'utf8' }, { npm_execpath: cli })).toBe('{"MIT":[]}')
  expect(execFileSync).toHaveBeenCalledWith(process.execPath, [cli, ...args], { cwd: process.cwd(), encoding: 'utf8' })
})

it.each([undefined, 'pnpm.cjs', '/tools/npm-cli.js'])('diagnoses absent or non-pnpm CLI: %s', npm_execpath => {
  expect(() => runPackagingPnpm(['build'], { cwd: process.cwd(), stdio: 'inherit' }, { npm_execpath })).toThrow('pnpm')
})
