import { describe, expect, it } from 'vitest'
import { estimateBytes, lintReplaySvg } from '../../src/core/replay/lint'

describe('replay export compatibility preflight', () => {
  it('accepts basic inline styles and supported animation modes in a static-safe export', () => {
    const doc = '<svg style="max-width:100%;height:auto; margin-bottom:0"><animate/><animate calcMode="linear"/><animateTransform calcMode="spline"/><animate calcMode="discrete"/></svg>'
    expect(lintReplaySvg(doc, { idsAllowed: false })).toEqual({ errors: [], warnings: [] })
  })

  it('blocks unsupported decoration and animation features, with one message per issue', () => {
    const doc = '<svg class="timeline" style=" display:block;; transform:scale(1); animation:none"><filter><feGaussianBlur/></filter><mask/><mask/><animate calcMode="paced"/></svg>'
    expect(lintReplaySvg(doc, { idsAllowed: false })).toEqual({
      errors: [
        '包含禁用标签 <filter>', '包含禁用标签 <mask>', '包含滤镜元素（fe*）', '包含 class 属性',
        '包含 CSS 动画', '行内 style 使用了非基础属性 transform', '行内 style 使用了非基础属性 animation',
        '使用了 calcMode="paced"',
      ],
      warnings: [],
    })
  })

  it.each([
    '<svg><g id="chapter"/></svg>',
    '<svg><rect fill="url( #chapter)"/></svg>',
    '<svg><image xlink:href="#chapter"/></svg>',
    '<svg><animate begin="chapter.click"/></svg>',
  ])('blocks each independent cross-element dependency for auto playback', doc => {
    expect(lintReplaySvg(doc, { idsAllowed: false }).errors).toHaveLength(1)
    const tap = lintReplaySvg(doc, { idsAllowed: true })
    expect(tap.errors).toEqual([])
    expect(tap.warnings).toEqual([expect.stringContaining('点击开始方案依赖 id')])
  })

  it('permits pending managed media before upload but checks them again for final export', () => {
    const doc = '<svg><image href="/media/scene.png"/><image href="http://127.0.0.1:5174/fixture.png"/><image href="https://example.invalid/pic.png"/><image href="data:image/png;base64,AAAA"/><image href="https://mmbiz.qpic.cn/img?a=1&amp;b=2"/><image href="https://mmbiz.qlogo.cn/pic"/></svg>'
    const pending = lintReplaySvg(doc, { idsAllowed: false, pendingLocalImages: true })
    expect(pending.errors).toEqual([expect.stringContaining('有 1 张图片还是本机地址'), expect.stringContaining('有 1 张图片不是公众号素材库地址')])
    expect(pending.warnings).toEqual([expect.stringContaining('有 1 张图片是内嵌数据')])
    const strict = lintReplaySvg(doc, { idsAllowed: false })
    expect(strict.errors).toEqual([expect.stringContaining('有 2 张图片还是本机地址'), pending.errors[1]])
    expect(strict.warnings).toEqual(pending.warnings)
  })

  it('uses UTF-8 bytes and estimates an uploaded URL without counting the whole inline image', () => {
    expect(estimateBytes('章节')).toBe(6)
    const inline = '<svg><title>章节</title><image href="data:image/png;base64,'
    const estimate = estimateBytes(inline + 'A'.repeat(800) + '"/></svg>')
    expect(estimate).toBe(estimateBytes(inline + 'AAAA"/></svg>'))
    expect(estimate).toBeGreaterThan(100)
    expect(estimate).toBeLessThan(200)
  })
})
