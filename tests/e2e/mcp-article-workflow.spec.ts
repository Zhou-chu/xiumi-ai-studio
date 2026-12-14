import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createInterface } from 'node:readline'
import { expect, test } from '@playwright/test'
import sharp from 'sharp'

type ToolReply = { isError?: boolean; content: Array<{ text: string }> }

test('MCP round trip: Chinese article, illustration, revision, version and offline mobile export', async ({ baseURL, page }, info) => {
  expect(baseURL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  const photo = info.outputPath('合成活动图片.png')
  const exportFile = info.outputPath('校园活动.html')
  await mkdir(dirname(photo), { recursive: true })
  await sharp({ create: { width: 240, height: 120, channels: 3, background: '#875ca0' } }).png().toFile(photo)
  const child = spawn(process.execPath, ['--import', 'tsx', 'mcp/server.ts'], {
    env: { ...process.env, XIUMI_API: baseURL, XIUMI_MCP_ALLOW_PUBLISH: '0' },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const closed = once(child, 'close')
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk })
  child.stdin.on('error', () => { /* A closed MCP pipe is reported by the missing reply. */ })
  const reader = createInterface({ input: child.stdout })
  const lines = reader[Symbol.asyncIterator]()
  let id = 0
  async function rpc(method: string, params: unknown) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n')
    const line = await lines.next()
    if (line.done) throw new Error(`MCP returned no response to ${method}: ${stderr}`)
    const reply = JSON.parse(line.value)
    expect(reply).toMatchObject({ jsonrpc: '2.0', id })
    expect(reply.error).toBeUndefined()
    return reply.result
  }
  async function tool<T>(name: string, args: Record<string, unknown>) {
    const result: ToolReply = await rpc('tools/call', { name, arguments: args })
    expect(result.isError, result.content[0]?.text).not.toBe(true)
    return JSON.parse(result.content[0].text) as T
  }
  type Saved = { id: string; title: string; revision: string }
  type Article = Saved & { blocks: Array<{ id: string; type: string; props: { title?: string } }> }
  try {
    expect(await rpc('initialize', { protocolVersion: '2025-06-18' })).toMatchObject({ protocolVersion: '2025-06-18' })
    expect(await tool('xiumi_status', {})).toMatchObject({ publishAllowedByMcp: false })
    const [asset] = await tool<Array<{ id: string }>>('xiumi_upload_asset', { file_path: photo })
    expect(asset.id).toBeTruthy()
    const original = '校园志愿活动'
    const revised = '校园志愿活动纪要'
    const body = '志愿者和同学整理了活动记录，并复核了会后的展览安排。'
    const { created } = await tool<{ created: Saved }>('xiumi_create_project', {
      text: `# ${original}\n\n## 现场安排\n\n${body}`,
      image_asset_ids: [asset.id], use_ai: false,
    })
    const { id: projectId, revision } = created
    expect(revision).toBeTruthy()
    const read = () => tool<Article>('xiumi_get_project', { id: projectId, full: true })
    expect(await read()).toMatchObject({ title: original, revision })
    const cover = (await read()).blocks.find(block => block.type === 'cover')
    expect(cover?.props.title).toBe(original)
    const edit = {
      project_id: projectId, revision,
      ops: [{ op: 'setMeta', title: revised }, { op: 'update', id: cover?.id, props: { title: revised } }],
    }
    expect(await tool('xiumi_apply_ops', { ...edit, dry_run: true })).toMatchObject({ applied: 2, preview: { title: revised } })
    expect(await read()).toMatchObject({ title: original, revision })
    const { project } = await tool<{ project: Saved }>('xiumi_apply_ops', edit)
    expect(project.revision).not.toBe(revision)
    expect(await read()).toMatchObject({ title: revised, revision: project.revision })
    await tool('xiumi_save_version', { project_id: projectId, label: '复核后的活动纪要' })
    expect(await tool('xiumi_list_versions', { project_id: projectId })).toEqual(
      expect.arrayContaining([expect.objectContaining({ label: '复核后的活动纪要' })]),
    )
    const { markdown } = await tool<{ markdown: string }>('xiumi_export_markdown', { project_id: projectId })
    expect(markdown).toContain(revised)
    expect(markdown).toContain(body)
    expect(await tool('xiumi_compile', { project_id: projectId, images: 'embed', save_to: exportFile, include_html: false })).not.toHaveProperty('html')
    const html = await readFile(exportFile, 'utf8')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route('**/*', route => route.abort())
    await page.setContent(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${html}`)
    await expect(page.getByText(revised, { exact: true })).toBeVisible()
    await expect(page.getByText(body, { exact: true })).toBeVisible()
    const photoNode = page.locator('img[src^="data:image/"]').first()
    await expect(photoNode).toBeVisible()
    expect(await photoNode.evaluate(async (image: HTMLImageElement) => { await image.decode(); return image.naturalWidth })).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  } finally {
    reader.close()
    child.stdin.end()
    child.kill()
    await closed
  }
})
