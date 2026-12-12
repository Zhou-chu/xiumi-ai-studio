// 文章字体与页面背景：写进主题覆盖项后，编译出的公众号 HTML 要带上
import { describe, expect, it } from 'vitest'
import { normalizeBlocks } from '../../src/core/blocks'
import { compileDoc, rootStyle } from '../../src/core/compiler'
import { ARTICLE_FONTS, hasPageBackground, PAGE_BACKGROUNDS, resolveTheme, THEMES } from '../../src/core/themes'
import type { Doc } from '../../src/core/types'

const doc = (overrides?: Doc['themeOverrides']): Doc => ({
  id: 'd', title: 't', author: '', digest: '', themeId: THEMES[0].id, themeOverrides: overrides,
  blocks: normalizeBlocks([{ type: 'paragraph', props: { content: '正文' } }]), createdAt: 0, updatedAt: 0,
})

describe('文章字体与页面背景', () => {
  it('提供樱花粉、天空蓝等浅色底色，纯白不算铺底色', () => {
    const names = PAGE_BACKGROUNDS.map((p) => p.name)
    expect(names).toEqual(expect.arrayContaining(['纯白', '樱花粉', '天空蓝']))
    expect(hasPageBackground('#FFFFFF')).toBe(false)
    expect(hasPageBackground('#fff')).toBe(false)
    for (const p of PAGE_BACKGROUNDS.filter((x) => x.id !== 'white')) expect(hasPageBackground(p.color)).toBe(true)
  })

  it('白底不加内边距，保持原有输出', () => {
    expect(rootStyle(resolveTheme(doc()))).not.toContain('padding')
  })

  it('铺底色时根节点带背景色和内边距', () => {
    const sakura = PAGE_BACKGROUNDS.find((p) => p.id === 'sakura')!.color
    const { html } = compileDoc(doc({ colors: { bg: sakura } as any }))
    const root = html.match(/^<section style="([^"]*)"/)![1]
    expect(root).toContain(`background-color:${sakura}`)
    expect(root).toContain('padding:20px 14px')
  })

  it('字体覆盖写进根节点，双引号转成单引号', () => {
    const kai = ARTICLE_FONTS.find((f) => f.id === 'kai')!
    const { html } = compileDoc(doc({ fontBody: kai.stack }))
    const root = html.match(/^<section style="([^"]*)"/)![1]
    expect(root).toContain("font-family:'Kaiti SC','STKaiti'")
  })
})
