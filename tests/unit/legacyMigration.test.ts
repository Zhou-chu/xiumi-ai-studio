import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, vi } from 'vitest'

it('previews a damaged legacy project as ignored while preserving the rest of the migration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'xiumi-legacy-migration-'))
  const legacy = join(root, 'old-install')
  const source = join(legacy, 'data')
  const target = join(root, 'current')
  vi.stubEnv('XIUMI_DATA_DIR', target)
  vi.stubEnv('XIUMI_SKIP_ENV_FILES', '1')
  const put = async (file: string, data: string) => {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, data)
  }
  const fixtureEnv = 'XIUMI_MIGRATION_FIXTURE=synthetic\n'
  const sourceProject = { id: 'usable', title: '旧版文稿', blocks: [], revision: 'old-revision' }
  try {
    await put(join(source, 'projects', 'damaged.json'), JSON.stringify({ id: 'wrong-id', title: '无效文稿' }))
    await put(join(source, 'projects', 'usable.json'), JSON.stringify(sourceProject))
    await put(join(source, 'templates', 'same.json'), JSON.stringify({ id: 'same', name: '旧模板' }))
    await put(join(target, 'templates', 'same.json'), JSON.stringify({ id: 'same', name: '当前模板' }))
    await put(join(source, 'assets', 'photo.png'), 'synthetic image bytes')
    await put(join(source, 'assets', '_index.json'), JSON.stringify({ photo: { file: 'photo.png' } }))
    await put(join(source, 'settings.json'), JSON.stringify({ ai: { activeId: 'old', profiles: [{ id: 'old', name: '旧模型' }] } }))
    await put(join(target, 'settings.json'), JSON.stringify({ ai: { activeId: 'current', profiles: [{ id: 'current', name: '当前模型' }] } }))
    await put(join(legacy, '.env'), fixtureEnv)

    const { resolveLegacy, planMerge, applyMerge } = await import('../../server/dataTools')
    const { dataDir, envFile } = resolveLegacy(`"${legacy}"`, target)
    expect(resolveLegacy(source, target)).toEqual({ dataDir, envFile })
    const plan = await planMerge(dataDir, envFile, target)
    expect(plan).toMatchObject({
      ignored: 1, counts: { projects: { add: 1, skip: 0 }, templates: { add: 0, skip: 1 } },
      ai: { add: ['旧模型'], withKeys: false }, env: { action: 'copy' },
    })
    const projectPath = join(target, 'projects', 'usable.json')
    await expect(readFile(projectPath)).rejects.toMatchObject({ code: 'ENOENT' })
    const result = await applyMerge(plan)
    expect(result).toEqual({ copied: 2, skipped: 1, aiAdded: 1, envCopied: true })
    const saved = JSON.parse(await readFile(projectPath, 'utf8'))
    expect(saved).toMatchObject({ id: 'usable', title: '旧版文稿' })
    expect(saved.revision).not.toBe(sourceProject.revision)
    await expect(readFile(join(target, 'projects', 'damaged.json'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(JSON.parse(await readFile(join(target, 'templates', 'same.json'), 'utf8')).name).toBe('当前模板')
    expect(JSON.parse(await readFile(join(target, 'assets', '_index.json'), 'utf8'))).toEqual({ photo: { file: 'photo.png' } })
    expect(JSON.parse(await readFile(join(target, 'settings.json'), 'utf8')).ai).toEqual({
      activeId: 'current', profiles: [{ id: 'current', name: '当前模型' }, { id: 'old', name: '旧模型' }],
    })
    await expect(readFile(join(target, '.env'), 'utf8')).resolves.toBe(fixtureEnv)
    await expect(readFile(join(source, 'projects', 'usable.json'), 'utf8')).resolves.toBe(JSON.stringify(sourceProject))
    const second = await planMerge(source, envFile, target)
    expect(second.env?.action).toBe('exists')
    expect(await applyMerge(second)).toEqual({ copied: 0, skipped: 3, aiAdded: 0, envCopied: false })
  } finally {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
})
