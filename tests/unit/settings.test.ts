import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

// 使用临时数据目录，避免覆盖本机的真实设置
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'xiumi-settings-'))
delete process.env.AI_API_KEY

let settings: typeof import('../../server/settings')
beforeAll(async () => {
  settings = await import('../../server/settings')
})

describe('ai settings', () => {
  it('masks keys and keeps the stored key when the masked value is sent back', async () => {
    const saved = await settings.saveAiSettings({
      activeId: 'a',
      profiles: [{ id: 'a', name: 'DeepSeek', provider: 'openai', baseUrl: 'https://api.deepseek.com/v1/', apiKey: 'sk-1234567890abcd', model: 'deepseek-chat', jsonMode: true }],
    })
    const pub = saved.profiles[0]
    expect(pub.apiKey).not.toContain('1234567890')
    expect(pub.apiKey.endsWith('abcd')).toBe(true)
    expect(pub.baseUrl).toBe('https://api.deepseek.com/v1')

    await settings.saveAiSettings({ activeId: 'a', profiles: [{ ...pub, name: '改名' }] })
    const p = await settings.getProfile()
    expect(p?.apiKey).toBe('sk-1234567890abcd')
    expect(p?.name).toBe('改名')
  })
  it('picks the active profile', async () => {
    await settings.saveAiSettings({
      activeId: 'b',
      profiles: [
        { id: 'a', name: 'A', provider: 'openai', baseUrl: 'http://a', apiKey: 'k1', model: 'm1', jsonMode: true },
        { id: 'b', name: 'B', provider: 'anthropic', baseUrl: 'http://b', apiKey: 'k2', model: 'm2', jsonMode: false },
      ],
    })
    expect((await settings.getProfile())?.name).toBe('B')
    expect((await settings.getProfile('a'))?.name).toBe('A')
  })
  it('does not reuse saved secrets at another origin or provider', async () => {
    const saved = await settings.saveAiSettings({ activeId: 'a', profiles: [{ id: 'a', provider: 'openai', baseUrl: 'https://one.example/v1', apiKey: 'test-secret', model: 'm' }] })
    await expect(settings.resolveDraftProfile({ ...saved.profiles[0], baseUrl: 'https://two.example/v1' })).rejects.toThrow('重新输入')
    await expect(settings.resolveDraftProfile({ ...saved.profiles[0], provider: 'anthropic' })).rejects.toThrow('重新输入')
    await expect(settings.saveAiSettings({ activeId: 'a', profiles: [{ ...saved.profiles[0], baseUrl: 'https://two.example/v1' }] })).rejects.toThrow('重新输入')
    expect((await settings.resolveDraftProfile({ ...saved.profiles[0], baseUrl: 'https://one.example/custom/v1' })).apiKey).toBe('test-secret')
    expect((await settings.resolveDraftProfile({ ...saved.profiles[0], baseUrl: 'https://two.example', apiKey: 'new-test-key' })).apiKey).toBe('new-test-key')
  })
  it('persists validated context and reasoning settings', async () => {
    await settings.saveAiSettings({ activeId: 'a', profiles: [{ id: 'a', baseUrl: 'https://one.example/v1', apiKey: 'test-key', contextWindow: 128000, reasoningEffort: 'high' }] })
    expect(await settings.getProfile('a')).toMatchObject({ contextWindow: 128000, reasoningEffort: 'high' })
    const draft = await settings.resolveDraftProfile({ contextWindow: -1, reasoningEffort: 'not a valid effort' })
    expect(draft.contextWindow).toBe(0)
    expect(draft.reasoningEffort).toBe('')
  })

  it('stores effort, context window, output limit and extra parameters, and cleans untrusted values', async () => {
    const saved = await settings.saveAiSettings({
      activeId: 'e',
      profiles: [
        { id: 'e', name: 'E', provider: 'openai', baseUrl: 'http://e', apiKey: 'k', model: 'm', jsonMode: true, reasoningEffort: 'High', efforts: ['low', 'high', 'low', 'x y', '', 'Medium'], contextWindow: 128000.7, maxOutputTokens: -5, extraBody: '{"enable_thinking": false}' },
        { id: 'f', name: 'F', provider: 'openai', baseUrl: 'http://f', apiKey: 'k', model: 'm', jsonMode: true, reasoningEffort: 'drop table;', extraBody: '[1,2]' },
        { id: 'g', name: 'G', provider: 'openai', baseUrl: 'http://g', apiKey: 'k', model: 'm', jsonMode: true, extraBody: 'not json' },
      ],
    })
    const [e, f, g] = saved.profiles
    expect(e).toMatchObject({ reasoningEffort: 'high', efforts: ['low', 'high', 'medium'], contextWindow: 128000, maxOutputTokens: 0, extraBody: '{"enable_thinking":false}' })
    expect(f).toMatchObject({ reasoningEffort: '', extraBody: '' })
    expect(g.extraBody).toBe('')
    // 临时测试的配置：没传的字段沿用已保存的
    const draft = await settings.resolveDraftProfile({ id: 'e', baseUrl: 'http://e', model: 'm' })
    expect(draft).toMatchObject({ reasoningEffort: 'high', contextWindow: 128000, efforts: ['low', 'high', 'medium'] })
    expect(await settings.resolveDraftProfile({ id: 'e', reasoningEffort: '' })).toMatchObject({ reasoningEffort: '' })
    expect(await settings.resolveDraftProfile({ id: 'e', model: 'm2' })).toMatchObject({ reasoningEffort: '', contextWindow: 0, maxOutputTokens: 0, efforts: [] })
  })
  it('retains saved provider for partial drafts and blocks implicit provider changes when saving', async () => {
    await settings.saveAiSettings({ activeId: 'claude', profiles: [{ id: 'claude', provider: 'anthropic', baseUrl: 'https://example.com/v1', apiKey: 'secret', model: 'claude' }] })
    expect(await settings.resolveDraftProfile({ id: 'claude' })).toMatchObject({ provider: 'anthropic', apiKey: 'secret' })
    await expect(settings.saveAiSettings({ activeId: 'claude', profiles: [{ id: 'claude', baseUrl: 'https://example.com/v1' }] })).rejects.toThrow('重新输入')
  })
  it('preserves valid custom effort spelling', async () => {
    expect(await settings.resolveDraftProfile({ reasoningEffort: 'Custom_Effort_2' })).toMatchObject({ reasoningEffort: 'Custom_Effort_2' })
  })

})

describe('portable settings lifecycle', () => {
  it('uses the read-only environment profile as a safe fallback without persisting its secret', async () => {
    const keys = ['AI_API_KEY', 'AI_PROVIDER', 'AI_BASE_URL', 'AI_MODEL'] as const
    const previous = keys.map(key => process.env[key])
    try {
      process.env.AI_API_KEY = 'sk-fixture-do-not-store'
      process.env.AI_PROVIDER = 'anthropic'
      delete process.env.AI_BASE_URL
      delete process.env.AI_MODEL
      const table = await settings.saveAiSettings({ activeId: 'removed', profiles: [{ id: 'env', apiKey: 'untrusted-override' }] })
      expect(table).toEqual({
        activeId: 'env',
        profiles: [{
          id: 'env', name: '.env 配置', provider: 'anthropic', baseUrl: 'https://api.anthropic.com',
          apiKey: 'sk-••••••tore', model: '', jsonMode: true, hasKey: true, readonly: true,
        }],
      })
      expect((await settings.getProfile('missing'))?.apiKey).toBe('sk-fixture-do-not-store')
      process.env.AI_PROVIDER = 'other'
      expect(await settings.getProfile()).toMatchObject({ provider: 'openai', baseUrl: 'https://api.deepseek.com/v1' })
      process.env.AI_BASE_URL = 'https://gateway.example.invalid/api'
      process.env.AI_MODEL = 'fixture-chat'
      expect(await settings.getProfile()).toMatchObject({ baseUrl: process.env.AI_BASE_URL, model: 'fixture-chat' })
      delete process.env.AI_API_KEY
      expect(await settings.getProfile()).toBeNull()
      expect(await settings.publicAiSettings()).toEqual({ activeId: '', profiles: [] })
    } finally {
      keys.forEach((key, i) => {
        if (previous[i] === undefined) delete process.env[key]
        else process.env[key] = previous[i]
      })
    }
  })

  it('rebuilds an invalid profile identifier and permits a no-key draft without saved settings', async () => {
    const table = await settings.saveAiSettings({ activeId: '', profiles: [{ id: 'not valid / old', jsonMode: false }] })
    expect(table.profiles[0]).toMatchObject({
      id: expect.stringMatching(/^\w{8}$/), name: '未命名模型', provider: 'openai',
      baseUrl: '', model: '', apiKey: '', hasKey: false, readonly: false, jsonMode: false,
    })
    expect(table.activeId).toBe(table.profiles[0].id)
    expect(await settings.resolveDraftProfile({})).toMatchObject({
      id: 'draft', name: '', model: '', baseUrl: '', apiKey: '', jsonMode: true,
    })
  })

  it('does not reuse a masked key when the replacement service URL cannot be parsed', async () => {
    const table = await settings.saveAiSettings({
      activeId: 'fixture',
      profiles: [{ id: 'fixture', baseUrl: 'https://gateway.example.invalid/v1', apiKey: 'sk-fixture-test-only' }],
    })
    await expect(settings.resolveDraftProfile({ ...table.profiles[0], baseUrl: 'not a model URL' })).rejects.toThrow('重新输入')
    expect(await settings.getProfile()).toMatchObject({ baseUrl: 'https://gateway.example.invalid/v1' })
  })
})
