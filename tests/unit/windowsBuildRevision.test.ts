import { execFileSync } from 'node:child_process'
import { beforeEach, expect, it, vi } from 'vitest'
import { windowsBuildRevision } from '../../scripts/windowsBuildRevision'

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }))
const run = vi.mocked(execFileSync)
const root = 'D:\\Sources\\Xiora'
const env = { ProgramFiles: 'E:\\Program Files', 'ProgramFiles(x86)': 'E:\\Program Files (x86)' }
const git = 'E:\\Program Files\\Git\\cmd\\git.exe'

beforeEach(() => { run.mockReset() })

it.each([['', 'abc1234'], [' M src/file.ts\n', 'abc1234+未提交改动']])(
  'reports the checked-out Git revision with its dirty marker, if any', (status, expected) => {
    run.mockReturnValueOnce('abc1234\n').mockReturnValueOnce(status)
    expect(windowsBuildRevision(root, env)).toBe(expected)
    expect(run.mock.calls).toEqual([
      [git, ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 5000 }],
      [git, ['status', '--porcelain'], { cwd: root, encoding: 'utf8', timeout: 5000 }],
    ])
  },
)

it('tries the standard alternate Programs location when the primary Git is unavailable', () => {
  run.mockImplementationOnce(() => { throw new Error('Git not installed here') })
    .mockReturnValueOnce('abc1234').mockReturnValueOnce('')
  expect(windowsBuildRevision(root, env)).toBe('abc1234')
  expect(run.mock.calls[1]?.[0]).toBe('E:\\Program Files (x86)\\Git\\cmd\\git.exe')
})

it('supports building without Git or from an exported source tree', () => {
  expect(windowsBuildRevision(root, { ProgramFiles: 'Program Files' })).toBe('unknown')
  expect(run).not.toHaveBeenCalled()
  run.mockImplementation(() => { throw new Error('Not a Git checkout') })
  expect(windowsBuildRevision(root, env)).toBe('unknown')
})

it('does not report a revision if Git returns unexpected output', () => {
  run.mockReturnValueOnce('not a revision').mockReturnValueOnce('still not a revision')
  expect(windowsBuildRevision(root, env)).toBe('unknown')
  expect(run.mock.calls.map((call) => call[1])).toEqual([['rev-parse', '--short', 'HEAD'], ['rev-parse', '--short', 'HEAD']])
})
