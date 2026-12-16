import { strToU8, zipSync } from 'fflate'
import sharp from 'sharp'
import { expect, test } from './fixture'

test('restores a template in the release UI and preserves a replacement photo after reopening', async ({ page, origin }) => {
  const stamp = 1_767_225_600_000
  const templateName = '活动模板恢复验收'
  const originalTitle = '备份中的原稿'
  const newTitle = '换图后的活动新稿'
  const originalImage = 'restore-original.png'
  const source = await sharp({ create: { width: 96, height: 64, channels: 3, background: '#123456' } }).png().toBuffer()
  const replacement = await sharp({ create: { width: 96, height: 64, channels: 3, background: '#ae3849' } }).png().toBuffer()
  const blocks = [{ id: 'restore-photo', type: 'image', props: {
    image: { src: `/media/${originalImage}` }, caption: '活动照片', variant: 'full',
  } }]
  const json = (value: unknown) => strToU8(JSON.stringify(value))
  const archive = zipSync({
    'xiumi-backup.json': json({ app: 'xiumi-ai-studio' }),
    'templates/restore-template.json': json({ id: 'restore-template', name: templateName, createdAt: stamp, blocks, themeId: 'minimal-magazine' }),
    'projects/restore-original.json': json({ id: 'restore-original', title: originalTitle, author: '', digest: '',
      createdAt: stamp, updatedAt: stamp, themeId: 'minimal-magazine', blocks }),
    'assets/_index.json': json({ 'restore-original': { id: 'restore-original', file: originalImage, name: '旧活动照片.png',
      width: 96, height: 64, size: source.byteLength, createdAt: stamp } }),
    [`assets/${originalImage}`]: source,
  })

  await page.goto(origin)
  const template = page.locator('.tpl-item').filter({ hasText: templateName })
  await page.getByTestId('tab-templates').click()
  await expect(template).toHaveCount(0)
  const more = page.getByTestId('toolbar-more')
  if (await more.isVisible()) await more.click()
  await page.getByTestId('open-data').click()
  await page.getByTestId('restore-file').setInputFiles({
    name: '活动备份.zip', mimeType: 'application/zip', buffer: Buffer.from(archive),
  })
  await expect(page.getByTestId('merge-plan')).toContainText(/模板：新增\s*1/)
  const before = await page.request.get(`${origin}/api/projects/restore-original`)
  expect(before.status()).toBe(404)
  await page.getByTestId('restore-apply').click()
  const result = page.getByTestId('merge-result')
  await expect(result).toContainText('已导入')
  await result.getByRole('button', { name: '刷新页面以显示导入的内容' }).click()

  await page.getByTestId('tab-templates').click()
  await template.getByRole('button', { name: '新建', exact: true }).click()
  const headline = page.getByRole('textbox', { name: '文章标题' })
  await expect(headline).toHaveValue(templateName)
  const photo = page.getByTestId('canvas').locator('img').first()
  await expect(photo).toHaveAttribute('src', /\/media\/restore-original\.png/)
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)

  await headline.fill(newTitle)
  await page.getByTestId('tab-assets').click()
  await page.getByTestId('asset-upload').setInputFiles({
    name: '新活动照片.png', mimeType: 'image/png', buffer: replacement,
  })
  const next = page.getByRole('img', { name: '新活动照片.png', exact: true })
  await expect(next).toBeVisible()
  const nextSrc = await next.getAttribute('src')
  expect(nextSrc).toMatch(/^\/media\//)
  expect(nextSrc).not.toContain(originalImage)
  await photo.click()
  await next.click()
  const mediaPath = nextSrc!.split('?')[0]
  const samePhoto = async () => new URL((await photo.getAttribute('src'))!, origin).pathname
  await expect.poll(samePhoto).toBe(mediaPath)
  await expect(page.getByTestId('save-status')).toHaveText('已保存')

  await page.getByTestId('tab-projects').click()
  const projectButton = (name: string) => page.getByRole('button', { name: new RegExp(name) })
  await projectButton(originalTitle).click()
  await expect(headline).toHaveValue(originalTitle)
  await expect(photo).toHaveAttribute('src', /\/media\/restore-original\.png/)
  await projectButton(newTitle).click()
  await expect(headline).toHaveValue(newTitle)
  await expect.poll(samePhoto).toBe(mediaPath)
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
})
