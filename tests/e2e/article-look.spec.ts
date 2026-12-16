import { expect, test } from '@playwright/test'

// 主题面板里的文章字体与页面背景：画布立即变化，撤销后恢复
test('article font and page background apply to the canvas and undo cleanly', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('tab-projects').click()
  await page.getByRole('button', { name: '新建空白项目' }).click()
  await expect(page.getByTestId('save-status')).toHaveText('已保存')
  const canvas = page.getByTestId('canvas')
  await expect(canvas).toHaveCSS('background-color', 'rgb(255, 255, 255)')

  await page.getByTestId('tab-theme').click()
  await expect(page.getByTestId('page-bg-white')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('page-bg-sakura').click()
  await expect(page.getByTestId('page-bg-sakura')).toHaveAttribute('aria-pressed', 'true')
  await expect(canvas).toHaveCSS('background-color', 'rgb(253, 240, 244)')
  await expect(canvas).toHaveCSS('padding-top', '20px')

  await page.getByTestId('page-bg-sky').click()
  await expect(canvas).toHaveCSS('background-color', 'rgb(237, 245, 252)')

  await page.getByTestId('article-fontBody').selectOption('kai')
  await expect(canvas).toHaveCSS('font-family', /Kaiti SC/)
  await page.getByTestId('article-fontHeading').selectOption('sans')
  await expect(page.getByTestId('article-fontHeading')).toHaveValue('sans')

  // 换回纯白：不再铺底色，也不留内边距
  await page.getByTestId('page-bg-white').click()
  await expect(canvas).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(canvas).toHaveCSS('padding-top', '0px')

  await page.keyboard.press('Control+z')
  await expect(canvas).toHaveCSS('background-color', 'rgb(237, 245, 252)')
})

test('toolbar shows the Xiora brand', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Xiora AI Studio')
  await expect(page.locator('.toolbar .brand')).toHaveText(/Xiora\s*AI Studio/)
})
