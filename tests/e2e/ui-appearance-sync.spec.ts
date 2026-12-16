import { expect, test, type Page } from '@playwright/test'

async function openSecondary(page: Page, control: ReturnType<Page['getByTestId']>) {
  if (!await control.isVisible()) await page.getByTestId('toolbar-more').click()
  await expect(control).toBeVisible()
}

async function previewBytes(page: Page) {
  await page.getByTestId('open-preview').click()
  const preview = await page.getByTestId('preview-frame').getAttribute('srcdoc')
  await page.getByRole('dialog', { name: '手机预览' }).getByRole('button', { name: '关闭' }).click()
  return preview
}

test('migrates a saved fork theme, syncs custom chrome across tabs, and leaves the article untouched', async ({ page, context }) => {
  await page.addInitScript(() => window.localStorage.setItem('xiumi-color-mode', 'dark'))
  const now = Date.now()
  const id = 'appearance-' + now
  const title = '界面配色不改变稿件'
  const saved = await page.request.put(`/api/projects/${id}`, { data: {
    id, title, author: '', digest: '', themeId: 'minimal-magazine', createdAt: now, updatedAt: now,
    blocks: [{ id: 'appearance-content', type: 'paragraph', props: { content: '同一篇内容', align: 'justify' } }],
  } })
  expect(saved.ok()).toBe(true)
  await page.route('**/api/projects', route => route.fulfill({ json: [{ id, title }] }))
  await page.goto('/')
  await expect(page.getByLabel('文章标题', { exact: true })).toHaveValue(title)
  await expect(page.locator('html')).toHaveAttribute('data-ui-theme', 'mono-dark')
  const originalPreview = await previewBytes(page)
  expect(originalPreview).toContain('同一篇内容')

  const other = await context.newPage()
  await other.goto('/')
  await expect(other.locator('html')).toHaveAttribute('data-ui-theme', 'mono-dark')
  const entry = page.getByRole('button', { name: '数据与备份', exact: true })
  await openSecondary(page, entry)
  await entry.click()
  await page.getByTestId('ui-accent-teal').click()
  await page.getByTestId('ui-font-select').selectOption('serif')
  await expect(page.getByTestId('ui-accent-teal')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.toolbar .brand')).toHaveCSS('font-family', /Noto Serif SC/)
  await expect(other.locator('html')).toHaveAttribute('data-ui-accent', 'teal')
  await expect(other.locator('html')).toHaveAttribute('data-ui-font', 'serif')
  await page.getByRole('dialog', { name: '数据与备份' }).getByRole('button', { name: '关闭' }).click()
  expect(await previewBytes(page)).toBe(originalPreview)

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-ui-accent', 'teal')
  const theme = page.getByTestId('color-mode-select')
  await openSecondary(page, theme)
  await theme.selectOption('upstream')
  await expect(other.locator('html')).not.toHaveAttribute('data-ui-theme')
  expect(await previewBytes(page)).toBe(originalPreview)
  await openSecondary(page, entry)
  await entry.click()
  await page.getByTestId('ui-accent-default').click()
  await page.getByTestId('ui-font-select').selectOption('default')
  await expect(page.locator('html')).not.toHaveAttribute('data-ui-accent')
  await expect(page.locator('html')).not.toHaveAttribute('data-ui-font')
})
