import { expect, test } from '@playwright/test'
import sharp from 'sharp'

test('damaged Word import offers recovery and does not block a subsequent import', async ({ request }) => {
  const bad = await request.post('/api/import', { multipart: { file: { name: 'broken.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('not a zip') } } })
  expect(bad.status()).toBe(400)
  const error = await bad.json()
  expect(error.error).toContain('请用 Word 重新另存为 .docx')
  expect(error.error).not.toContain('jszip')
  const good = await request.post('/api/import', { multipart: { file: { name: 'recovery.md', mimeType: 'text/markdown', buffer: Buffer.from('# 测试标题\n\n导入恢复正常。') } } })
  expect(good.ok()).toBe(true)
  expect((await good.json()).text).toContain('导入恢复正常。')
})

test('a mixed drop keeps the typed draft and imports the photo when Word is damaged', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('open-import').click()
  const draft = page.getByTestId('import-text')
  await draft.fill('# 活动稿\n\n保留我刚写的文字。')
  const word = page.waitForResponse(response => new URL(response.url()).pathname === '/api/import'
    && response.request().method() === 'POST')
  const photo = page.waitForResponse(response => new URL(response.url()).pathname === '/api/assets'
    && response.request().method() === 'POST')
  const png = await sharp({ create: { width: 40, height: 32, channels: 3, background: '#2873b8' } }).png().toBuffer()
  await draft.evaluate((element, data) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['unfinished Word document'], '活动稿.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }))
    const bytes = Uint8Array.from(data)
    transfer.items.add(new File([bytes], '活动照片.png', { type: 'image/png' }))
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  }, [...png])
  expect((await word).status()).toBe(400)
  expect((await photo).ok()).toBe(true)
  await expect(draft).toHaveValue('# 活动稿\n\n保留我刚写的文字。')
  await expect(page.getByText(/正文 .*图片 1 张/)).toBeVisible()
  await expect(page.getByText(/活动稿\.docx.*请用 Word 重新另存为/)).toBeVisible()
})

test('an empty extracted text file cannot erase a draft in progress', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('open-import').click()
  const draft = page.getByTestId('import-text')
  const original = '# 活动稿\n\n本段尚未保存。'
  await draft.fill(original)
  const response = page.waitForResponse(res => new URL(res.url()).pathname === '/api/import'
    && res.request().method() === 'POST')
  await page.getByTestId('import-file').setInputFiles({
    name: '空白文稿.txt', mimeType: 'text/plain', buffer: Buffer.from('\ufeff \n '),
  })
  const imported = await response
  expect(imported.ok()).toBe(true)
  expect(await imported.json()).toEqual({ text: ' \n ', assets: [] })
  await expect(page.getByTestId('generate')).toBeEnabled()
  await expect(draft).toHaveValue(original)
})
