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

it.each([
  ['empty settings', null, []],
  ['wrong profile collection', { ai: { profiles: { old: {} } } }, []],
  ['mixed profile collection', { ai: { activeId: 'removed', profiles: [
    null, { id: ' ' }, { id: 29 }, { id: 'old', name: '旧模型', apiKey: 'fixture-key' },
    { id: 'old', name: '重复的旧模型' }, { id: 'below', name: '备用模型' },
  ] } }, ['旧模型', '备用模型']],
] as const)('keeps valid project files recoverable with %s', async (_case, settings, added) => {
  const root = await mkdtemp(join(tmpdir(), 'xiumi-partial-legacy-'))
  const source = join(root, 'legacy')
  const target = join(root, 'current')
  const current = { ai: { activeId: 'missing', profiles: [{ id: 'current', name: '本机模型' }] }, keep: true }
  try {
    await mkdir(join(source, 'projects'), { recursive: true })
    await mkdir(target)
    const config = JSON.stringify(settings)
    await writeFile(join(source, 'settings.json'), config)
    await writeFile(join(source, 'projects', 'usable.json'), JSON.stringify({ id: 'usable', title: '待恢复文稿', blocks: [] }))
    await writeFile(join(target, 'settings.json'), JSON.stringify(current))
    const { planMerge, applyMerge } = await import('../../server/dataTools')
    const preview = await planMerge(source, null, target)
    expect(preview.counts.projects).toEqual({ add: 1, skip: 0 })
    expect(preview.ai).toMatchObject({ add: added, withKeys: added.length > 0 })
    expect(await applyMerge(preview)).toMatchObject({ copied: 1, aiAdded: added.length })
    const restored = JSON.parse(await readFile(join(target, 'projects', 'usable.json'), 'utf8'))
    expect(restored.title).toBe('待恢复文稿')
    const targetSettings = JSON.parse(await readFile(join(target, 'settings.json'), 'utf8'))
    expect(targetSettings.keep).toBe(true)
    expect(targetSettings.ai.profiles.map((p: { name: string }) => p.name)).toEqual(['本机模型', ...added])
    expect(targetSettings.ai.activeId).toBe(added.length ? 'current' : current.ai.activeId)
    await expect(readFile(join(source, 'settings.json'), 'utf8')).resolves.toBe(config)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it.each([
  ['null source index', null, {}, {}],
  ['array source index', [{ file: 'photo.png' }], {}, {}],
  ['mixed index entries', { good: { file: 'photo.png' }, missing: { file: 'missing.png' }, broken: { file: 1 } }, {}, { good: { file: 'photo.png' } }],
  ['unreadable destination index', { good: { file: 'photo.png' } }, null, null],
] as const)('keeps projects and image files recoverable with %s', async (_name, sourceIndex, targetIndex, expected) => {
  const root = await mkdtemp(join(tmpdir(), 'xiumi-legacy-index-'))
  const source = join(root, 'legacy')
  const target = join(root, 'current')
  const put = async (file: string, value: string) => {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, value)
  }
  try {
    await put(join(source, 'projects', 'notes.json'), JSON.stringify({ id: 'notes', title: '活动文稿', blocks: [] }))
    await put(join(source, 'assets', 'photo.png'), 'synthetic image bytes')
    await put(join(source, 'assets', '_index.json'), JSON.stringify(sourceIndex))
    const destinationIndex = join(target, 'assets', '_index.json')
    await put(destinationIndex, JSON.stringify(targetIndex))
    const { planMerge, applyMerge } = await import('../../server/dataTools')
    const plan = await planMerge(source, null, target)
    expect(plan.counts).toMatchObject({ projects: { add: 1, skip: 0 }, assets: { add: 1, skip: 0 } })
    expect(await applyMerge(plan)).toEqual({ copied: 2, skipped: 0, aiAdded: 0, envCopied: false })
    expect(JSON.parse(await readFile(join(target, 'projects', 'notes.json'), 'utf8')).title).toBe('活动文稿')
    await expect(readFile(join(target, 'assets', 'photo.png'), 'utf8')).resolves.toBe('synthetic image bytes')
    expect(JSON.parse(await readFile(destinationIndex, 'utf8'))).toEqual(expected)
    await expect(readFile(join(source, 'assets', '_index.json'), 'utf8')).resolves.toBe(JSON.stringify(sourceIndex))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('rechecks same-name local files created after preview and fills only missing index entries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'xiumi-late-legacy-'))
  const source = join(root, 'legacy')
  const target = join(root, 'current')
  const env = join(source, '.env')
  const put = async (file: string, value: string) => {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, value)
  }
  try {
    await put(join(source, 'assets', 'photo.png'), 'legacy copy')
    await put(join(source, 'assets', '_index.json'), JSON.stringify({ same: { file: 'photo.png', label: '旧标题' }, recovered: { file: 'photo.png' } }))
    await put(env, 'XIUMI_FIXTURE=legacy\n')
    const { planMerge, applyMerge } = await import('../../server/dataTools')
    const plan = await planMerge(source, env, target)
    expect(plan.env?.action).toBe('copy')
    await put(join(target, '.env'), 'XIUMI_FIXTURE=current\n')
    await put(join(target, 'assets', 'photo.png'), 'current copy')
    await put(join(target, 'assets', '_index.json'), JSON.stringify({ same: { file: 'photo.png', label: '我的标题' } }))
    expect(await applyMerge(plan)).toEqual({ copied: 0, skipped: 1, aiAdded: 0, envCopied: false })
    await expect(readFile(join(target, '.env'), 'utf8')).resolves.toBe('XIUMI_FIXTURE=current\n')
    await expect(readFile(join(target, 'assets', 'photo.png'), 'utf8')).resolves.toBe('current copy')
    expect(JSON.parse(await readFile(join(target, 'assets', '_index.json'), 'utf8'))).toEqual({
      same: { file: 'photo.png', label: '我的标题' }, recovered: { file: 'photo.png' },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('preserves both profile sets when independent previewed migrations commit together', async () => {
  const root = await mkdtemp(join(tmpdir(), 'xiumi-parallel-migration-'))
  const target = join(root, 'current')
  const sources = ['library-a', 'library-b'].map(id => ({ id, path: join(root, id) }))
  try {
    await mkdir(target)
    await writeFile(join(target, 'settings.json'), JSON.stringify({
      ai: { activeId: 'local', profiles: [{ id: 'local' }] }, appearance: { theme: 'dark' },
    }))
    for (const { id, path } of sources) {
      await mkdir(path)
      await writeFile(join(path, 'settings.json'), JSON.stringify({ ai: { profiles: [{ id }] } }))
    }
    const { planMerge, applyMerge } = await import('../../server/dataTools')
    const plans = await Promise.all(sources.map(({ path }) => planMerge(path, null, target)))
    expect((await Promise.all(plans.map(applyMerge))).map(result => result.aiAdded)).toEqual([1, 1])
    const saved = JSON.parse(await readFile(join(target, 'settings.json'), 'utf8'))
    expect(saved).toMatchObject({ ai: { activeId: 'local' }, appearance: { theme: 'dark' } })
    expect(saved.ai.profiles.map((profile: { id: string }) => profile.id).sort()).toEqual(['library-a', 'library-b', 'local'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('restores the template, history, and indexed photo together into a clean library', async () => {
  const root = await mkdtemp(join(tmpdir(), 'xiumi-legacy-library-'))
  const source = join(root, '旧安装', 'data')
  const target = join(root, '新安装', 'data')
  const put = async (dir: string, rel: string, contents: string | Buffer) => {
    const file = join(dir, rel)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, contents)
  }
  const photo = Buffer.from('synthetic photo fixture')
  const entries = {
    'projects/story.json': JSON.stringify({ id: 'story', title: '旧活动稿件', blocks: [] }),
    'versions/story/reviewed.json': JSON.stringify({ id: 'reviewed', label: '终审', doc: { id: 'story', title: '终审稿', blocks: [] } }),
    'templates/school.json': JSON.stringify({ id: 'school', name: '校园活动模板', blocks: [] }),
    'components/heading.json': JSON.stringify({ id: 'heading', name: '同款标题', blocks: [] }),
    'themes/mono.json': JSON.stringify({ id: 'mono', name: '黑白版' }),
    'assets/photo.png': photo,
    'assets/_index.json': JSON.stringify({
      photo: { file: 'photo.png', name: '活动照' },
      missing: { file: 'not-in-backup.png' },
    }),
  }
  try {
    for (const [rel, contents] of Object.entries(entries)) await put(source, rel, contents)
    await put(source, 'logs/app.log', 'synthetic noise')
    const { resolveLegacy, planMerge, applyMerge } = await import('../../server/dataTools')
    expect(() => resolveLegacy(' ', target)).toThrow('请填写')
    expect(() => resolveLegacy(join(root, 'missing'), target)).toThrow('找不到')
    const empty = join(root, 'empty')
    await mkdir(empty)
    expect(() => resolveLegacy(empty, target)).toThrow('没有 Xiora AI Studio 的数据')
    expect(() => resolveLegacy(source, source)).toThrow('无需迁移')
    expect(() => resolveLegacy(source, join(source, 'nested'))).toThrow('无需迁移')

    const legacy = resolveLegacy(join(root, '旧安装'), target)
    expect(legacy).toEqual({ dataDir: source, envFile: null })
    const plan = await planMerge(legacy.dataDir, legacy.envFile, target)
    expect(plan.files).toHaveLength(6)
    expect(plan.ignored).toBe(1)
    await expect(readFile(join(target, 'templates', 'school.json'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await applyMerge(plan)).toEqual({ copied: 6, skipped: 0, aiAdded: 0, envCopied: false })
    const project = JSON.parse(await readFile(join(target, 'projects', 'story.json'), 'utf8'))
    expect(project).toMatchObject({ id: 'story', title: '旧活动稿件', blocks: [] })
    for (const [rel, contents] of Object.entries(entries)) {
      expect(await readFile(join(source, rel))).toEqual(Buffer.from(contents))
      if (!['projects/story.json', 'assets/_index.json'].includes(rel)) {
        expect(await readFile(join(target, rel))).toEqual(Buffer.from(contents))
      }
    }
    expect(JSON.parse(await readFile(join(target, 'assets', '_index.json'), 'utf8'))).toEqual({
      photo: { file: 'photo.png', name: '活动照' },
    })
    await expect(readFile(join(target, 'logs', 'app.log'))).rejects.toMatchObject({ code: 'ENOENT' })
    const again = await planMerge(source, null, target)
    expect(await applyMerge(again)).toEqual({ copied: 0, skipped: 6, aiAdded: 0, envCopied: false })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('repairs a missing active model when restoring into a clean install with no local preferences', async () => {
  const root = await mkdtemp(join(tmpdir(), 'xiumi-legacy-model-'))
  const source = join(root, 'data')
  const target = join(root, 'current')
  try {
    await mkdir(source)
    const old = { ai: { activeId: 'deleted', profiles: [{ id: 'first' }, { id: 'second' }] } }
    await writeFile(join(source, 'settings.json'), JSON.stringify(old))
    const { resolveLegacy, planMerge, applyMerge } = await import('../../server/dataTools')
    expect(resolveLegacy(source, target)).toEqual({ dataDir: source, envFile: null })
    const plan = await planMerge(source, null, target)
    expect(plan.ai).toEqual({ add: ['first', 'second'], skip: [], withKeys: false })
    expect(await applyMerge(plan)).toMatchObject({ aiAdded: 2, envCopied: false })
    expect(JSON.parse(await readFile(join(target, 'settings.json'), 'utf8')).ai).toEqual({
      activeId: 'first', profiles: old.ai.profiles,
    })
  } finally { await rm(root, { recursive: true, force: true }) }
})

it('keeps a model added after preview instead of replacing the newer configuration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'xiumi-legacy-late-model-'))
  const source = join(root, 'old')
  const target = join(root, 'current')
  const profile = (name: string) => ({ ai: { activeId: 'env', profiles: [{ id: 'local', name }] } })
  try {
    await Promise.all([mkdir(source), mkdir(target)])
    await writeFile(join(source, 'settings.json'), JSON.stringify(profile('旧版模型')))
    const { planMerge, applyMerge } = await import('../../server/dataTools')
    const preview = await planMerge(source, null, target)
    expect(preview.ai.add).toEqual(['旧版模型'])
    const newer = JSON.stringify(profile('新版模型'))
    await writeFile(join(target, 'settings.json'), newer)
    expect(await applyMerge(preview)).toMatchObject({ aiAdded: 0 })
    await expect(readFile(join(target, 'settings.json'), 'utf8')).resolves.toBe(newer)
    expect((await planMerge(source, null, target)).ai).toEqual({ add: [], skip: ['旧版模型'], withKeys: false })
  } finally { await rm(root, { recursive: true, force: true }) }
})
