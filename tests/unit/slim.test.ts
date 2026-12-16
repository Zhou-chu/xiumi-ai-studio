// 草稿箱长度：压缩（看起来不变）、拆成几篇，以及「把文章交给我」的粘贴判断
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { createBlock } from '../../src/core/blocks'
import { classifyPaste, sortFiles } from '../../src/core/intake'
import { shortColor, slimHtml, slimPath, slimStyle, splitDecls } from '../../src/core/slim'
import { splitBlocks } from '../../src/core/split'
import type { Block } from '../../src/core/types'

const parse = (s: string) => new JSDOM(s).window.document

/** 把（大写、小写 l）路径还原成绝对坐标点，用来核对压缩前后几何一致 */
function points(d: string): number[][] {
  const tokens = d.match(/[MLlZ]|-?(?:\d*\.\d+|\d+\.?)/g)!
  const out: number[][] = []
  let cmd = ''
  let nums: number[] = []
  let [x, y] = [0, 0]
  const flush = () => {
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const rel = cmd === 'l'
      x = rel ? x + nums[i] : nums[i]
      y = rel ? y + nums[i + 1] : nums[i + 1]
      out.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100])
    }
    nums = []
  }
  for (const t of tokens) {
    if (/[A-Za-z]/.test(t)) {
      flush()
      cmd = t
    } else nums.push(Number(t))
  }
  flush()
  return out
}

const wave = (n: number, step = 1.2) => 'M0 15' + Array.from({ length: n }, (_, i) => `L${((i + 1) * step).toFixed(1)} ${(15 + 8 * Math.sin((i + 1) / 4)).toFixed(2)}`).join('')

describe('压缩行内样式', () => {
  it('保留 CSS 数学表达式中有类型的零长度', () => {
    expect(slimStyle('width: calc(100% - 0px); padding: max(0px, 1%); margin: 0px'))
      .toBe('width:calc(100% - 0px);padding:max(0px,1%);margin:0')
  })
  it('分号在括号里不拆（背景图的 data URL）', () => {
    expect(splitDecls('color: red; background-image: url("data:image/svg+xml;utf8,<svg/>"); margin: 0')).toEqual(['color: red', 'background-image: url("data:image/svg+xml;utf8,<svg/>")', 'margin: 0'])
  })
  it('去掉空格和重复声明（留生效的那次，在它原来的位置），颜色写短，!important 优先', () => {
    expect(slimStyle('color: #FFFFFF; margin: 0px 0px 10px; color: rgb(0, 0, 0); font-size: 15px !important; font-size: 12px')).toBe('margin:0 0 10px;color:#000;font-size:15px!important')
    // 简写和分写的先后关系不变
    expect(slimStyle('margin-top: 5px; margin: 0; margin-top: 6px')).toBe('margin:0;margin-top:6px')
    expect(shortColor('#A0522D #aabbcc')).toBe('#a0522d #abc')
    // url 里的内容不动
    expect(slimStyle('background-image: url(/media/a.jpg?w=10px)')).toBe('background-image:url(/media/a.jpg?w=10px)')
  })
})

describe('压缩装饰图形的路径', () => {
  it('折线改写成相对坐标、去掉几乎共线的点，点的位置不变', () => {
    const d = wave(120)
    const s = slimPath(d)!
    expect(s.length).toBeLessThan(d.length * 0.7)
    // 留下的点都是原来的点（取整到 0.01）
    const orig = new Set(points(d).map((p) => p.join(',')))
    for (const p of points(s)) expect(orig.has(p.join(','))).toBe(true)
    expect(points(s)[0]).toEqual([0, 15])
    expect(points(s).at(-1)).toEqual(points(d).at(-1))
  })
  it('只保留两位小数时（容差 0）点数不变', () => {
    const d = wave(40)
    expect(points(slimPath(d, 0)!)).toHaveLength(points(d).length)
  })
  it('保留从设计软件导入的 SVG 科学记数法坐标，包括大写 E', () => {
    const expected = slimPath('M100 2L130 14L155 3')
    expect(expected).not.toBeNull()
    expect(slimPath('M1E2 20e-1L1.3E+2 14L155 3')).toBe(expected)
    expect(points(expected!)).toEqual([[100, 2], [130, 14], [155, 3]])
  })
  it('超出压缩器可安全取整的路径保持原样', () => {
    expect(slimPath('M1e309 5L130 14')).toBeNull()
    expect(slimPath('M1e16 5L130 14')).toBeNull()
  })
  it('弧线、相对坐标的路径原样保留', () => {
    expect(slimPath('M10 10A5 5 0 011 20')).toBeNull()
    expect(slimPath('m10 10l5 5')).toBeNull()
  })
})

describe('压缩整篇', () => {
  const svg = `<svg viewBox="0 0 360 30" style="display: block; width: 100%"><path d="${wave(60)}" fill="none" stroke="#660874" stroke-dasharray="2 1.5"></path><path d="${wave(60)}" fill="none" stroke="#660874"></path><text x="10" y="10" font-family="Menlo, monospace" fill="#660874" opacity="0.6">A</text><text x="40" y="10" font-family="Menlo, monospace" fill="#660874" opacity="0.6">B</text><text x="70" y="10" font-family="Menlo, monospace" fill="#660874" opacity="0.6">C</text></svg>`
  const html = `<section style="font-size: 15px; color: #333333;"><p style="margin: 0px;">正文 <strong>重点</strong></p>${svg}</section>`
  const r = slimHtml(html, parse)
  const doc = parse(r.html)

  it('变短，文字不变', () => {
    expect(r.after).toBeLessThan(r.before)
    expect(doc.body.textContent).toBe(parse(html).body.textContent)
    expect(doc.querySelector('section')!.getAttribute('style')).toBe('font-size:15px;color:#333')
  })
  it('虚线路径不去点（花纹沿路径长度排布）', () => {
    const [dashed, solid] = Array.from(doc.querySelectorAll('path'))
    expect(points(dashed.getAttribute('d')!)).toHaveLength(61)
    expect(points(solid.getAttribute('d')!).length).toBeLessThan(61)
  })
  it('相同的可继承属性提到分组上；透明度不继承，留在各自身上', () => {
    const groups = Array.from(doc.querySelectorAll('svg > g'))
    // 两条路径一组（填充、描边相同），三个文字一组
    expect(groups.map((g) => g.children.length)).toEqual([2, 3])
    expect(groups[0].getAttribute('stroke')).toBe('#660874')
    const g = groups[1]
    expect(g.getAttribute('font-family')).toBe('Menlo, monospace')
    expect(g.querySelectorAll('text')).toHaveLength(3)
    for (const t of Array.from(g.querySelectorAll('text'))) {
      expect(t.hasAttribute('font-family')).toBe(false)
      expect(t.getAttribute('opacity')).toBe('0.6')
    }
  })
  it('保留 SVG 渐变引用中区分大小写的标识，只压缩实际颜色', () => {
    const original = '<svg><defs><linearGradient id="AABBCC"><stop stop-color="#AABBCC"></stop></linearGradient></defs><rect width="20" height="10" fill="url(#AABBCC)" stroke="#FFFFFF"></rect></svg>'
    const doc = parse(slimHtml(original, parse).html)
    expect(doc.querySelector('linearGradient')?.id).toBe('AABBCC')
    expect(doc.querySelector('rect')?.getAttribute('fill')).toBe('url(#AABBCC)')
    expect(doc.querySelector('rect')?.getAttribute('stroke')).toBe('#fff')
    expect(doc.querySelector('stop')?.getAttribute('stop-color')).toBe('#abc')
  })
  it('再压一次不会更改，也不会变长', () => {
    const again = slimHtml(r.html, parse)
    expect(again.after).toBe(r.after)
  })
})

describe('拆成几篇', () => {
  const blocks: Block[] = Array.from({ length: 8 }, (_, i) => (i % 2 ? createBlock('paragraph') : createBlock('heading')))
  const size = new Map(blocks.map((b, i) => [b, [3000, 6000, 2000, 7000, 3000, 5000, 1000, 4000][i]]))
  it('每篇不超过上限，尽量在标题前断开', () => {
    const r = splitBlocks(blocks, (b) => size.get(b)!, 12000, (b) => b.type === 'heading')
    for (const p of r.parts) expect(p.reduce((n, b) => n + size.get(b)!, 0)).toBeLessThanOrEqual(12000)
    expect(r.parts.flat()).toEqual(blocks)
    for (const p of r.parts) expect(p[0].type).toBe('heading')
    expect(r.oversize).toEqual([])
  })
  it('单个模块就超出上限的标出来', () => {
    const r = splitBlocks(blocks, (b) => (b === blocks[3] ? 30000 : 100), 12000, () => false)
    expect(r.oversize).toEqual([4])
  })
})

describe('把文章交给我', () => {
  it('链接、排好版的推文、文字', () => {
    expect(classifyPaste(' https://mp.weixin.qq.com/s/abc ', '')).toEqual({ kind: 'url', url: 'https://mp.weixin.qq.com/s/abc' })
    expect(classifyPaste('文章', '<section data-tools="秀米"><p>文章</p></section>').kind).toBe('rich')
    expect(classifyPaste('文章', '<p>文章</p><img src="x.jpg">')).toMatchObject({ kind: 'rich', images: 1 })
    expect(classifyPaste('文章', '<p>文章</p>').kind).toBe('text')
    // Word 里复制的文字交给排版
    expect(classifyPaste('文章', '<p class=MsoNormal style="mso-margin-top-alt:auto">文章<o:p></o:p></p>').kind).toBe('text')
    // 链接后面还有文字就是文字
    expect(classifyPaste('https://a.com 看这篇', '').kind).toBe('text')
  })
  it('拖进来的文件分成文稿和照片', () => {
    const f = (name: string, type = '') => new File(['x'], name, { type })
    const r = sortFiles([f('稿子.docx'), f('a.jpg', 'image/jpeg'), f('b.PNG'), f('x.pdf', 'application/pdf')])
    expect(r.docs.map((x) => x.name)).toEqual(['稿子.docx'])
    expect(r.images.map((x) => x.name)).toEqual(['a.jpg', 'b.PNG'])
    expect(r.other.map((x) => x.name)).toEqual(['x.pdf'])
  })
})

it('preserves URL spacing while compacting comma lists and prioritizing uppercase !IMPORTANT', () => {
  expect(slimStyle('background-image: url("a b.png") , url("c d.png"); color: #FFF \t !IMPORTANT; color: #000'))
    .toBe('background-image:url("a b.png"),url("c d.png");color:#fff!important')
  expect(slimStyle('margin: 2px!important; margin: 3px !Important')).toBe('margin:3px!important')
})

it('keeps SVG adjacent decimals, signed exponents and trailing decimal points legible', () => {
  expect(slimPath('M.25.5 L1e-1 2. Z')).toBe('M.25.5.1 2Z')
})

it('preserves figure commands across closepath, curves and mixed line directions', () => {
  const paths = [
    ['M2 3 H10 V11 C12 13 14 15 16 17 S18 19 20 21 Q22 23 24 25 T26 27 Z', 'M2 3H10V11C12 13 14 15 16 17S18 19 20 21Q22 23 24 25T26 27Z'],
    ['M2 3 4 5 6 7', 'M2 3 6 7'],
    ['M1 1 L2 1 L1 1', 'M1 1 2 1 1 1'],
    ['M1 2 H3 L4 5', 'M1 2H3L4 5'],
  ]
  for (const [original, expected] of paths) expect(slimPath(original), original).toBe(expected)
})

it.each(['', 'M', 'M1 2L3', 'M1 2Z4', 'L1 2', 'M1 2 Q1 2 3'])(
  'does not rewrite an empty or incomplete SVG path (%s)', path => {
    expect(slimPath(path)).toBeNull()
  },
)

it('omits empty declarations but leaves quoted semicolons in CSS values', () => {
  expect(slimStyle('; no-colon; padding: ; color: #FF0; font-family: "A;B"; ;'))
    .toBe('color:#ff0;font-family:"A;B"')
  expect(slimStyle('margin: 0px; border-color:rgb(999,0,0)')).toBe('margin:0;border-color:#f00')
})

it('keeps independent SVG paint and unhandled paths intact when other style bytes are saved', () => {
  const original = '<section style=" "><svg><path/><path d="M1 2A1 1 0 0 0 3 4"/><rect fill="red"/><rect fill="blue"/></svg></section>'
  // Whitespace makes compaction useful without relying on parser tag expansion.
  const doc = parse(slimHtml(original.replace('<svg>', '<svg style="display: block; margin: 0px 0px 0px 0px               ">'), parse).html)
  expect(doc.querySelector('section')?.hasAttribute('style')).toBe(false)
  expect(doc.querySelector('path')?.getAttribute('d')).toBeNull()
  expect(doc.querySelectorAll('path')[1]?.getAttribute('d')).toBe('M1 2A1 1 0 0 0 3 4')
  expect([...doc.querySelectorAll('svg > rect')].map(rect => rect.getAttribute('fill'))).toEqual(['red', 'blue'])
  expect(slimHtml('<img src=a>', parse).html).toBe('<img src=a>')
})
