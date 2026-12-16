import { expect, test } from '@playwright/test'

test('synthetic preview can edit and save a temporary draft without backend requests', async ({ page }) => {
  const externalRequests: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.origin !== 'http://127.0.0.1:5357' || /^\/(api|media)\//.test(url.pathname)) externalRequests.push(request.url())
  })
  await page.goto('/')
  await expect(page.getByTestId('static-preview-notice')).toContainText('刷新后清空')
  await expect(page.getByTestId('canvas')).toBeVisible()
  await expect(page.getByTestId('save-status')).toHaveText('已保存')
  await page.getByRole('textbox', { name: '文章标题' }).fill('静态演示测试文章')
  await expect(page.getByTestId('save-status')).toHaveText('已保存')
  await expect(page.getByRole('textbox', { name: '文章标题' })).toHaveValue('静态演示测试文章')
  await page.reload()
  await expect(page.getByRole('textbox', { name: '文章标题' })).toHaveValue('未命名推文')
  expect(externalRequests).toEqual([])
})
