// 文字样式与组件定位：字号、斜体、下划线、删除线、行距、字距、段距、左右边距
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { setSlotTypo, slotTypos } from '../../src/core/slots'

const parse = (s: string) => new JSDOM(s).window.document

describe('文字样式', () => {
  it('读出字号、行距、字距，并显示没有设置的项为空', () => {
    const html = '<p style="font-size: 16px; line-height: 2; letter-spacing: 1px; margin: 0px 0px 13px">正文第一段落内容在这里。</p>'
    const t = slotTypos(html, parse).t0!
    expect(t.size).toBe(16)
    expect(t.lineHeight).toBe(2)
    expect(t.letterSpacing).toBe(1)
    expect(t.paraSpacing).toBe(13)
    expect(t.sideMargin).toBe(0)
    expect([t.italic, t.underline, t.strike]).toEqual([false, false, false])
  })

  it('改字号，并去掉内层自己的字号', () => {
    const html = '<p style="font-size: 14px"><span style="font-size: 12px">正文第一段落内容在这里。</span></p>'
    const out = setSlotTypo(html, 't0', { size: 20 }, parse)
    expect(out).toContain('font-size: 20px')
    expect(out).not.toContain('12px')
    expect(slotTypos(out, parse).t0!.size).toBe(20)
  })

  it('斜体、下划线、删除线可以叠加，也能分别去掉', () => {
    const html = '<p style="font-size: 14px">正文第一段落内容在这里。</p>'
    let out = setSlotTypo(html, 't0', { italic: true, underline: true }, parse)
    out = setSlotTypo(out, 't0', { strike: true }, parse)
    const on = slotTypos(out, parse).t0!
    expect([on.italic, on.underline, on.strike]).toEqual([true, true, true])
    expect(out).toContain('text-decoration: underline line-through')
    out = setSlotTypo(out, 't0', { underline: false }, parse)
    const half = slotTypos(out, parse).t0!
    expect([half.italic, half.underline, half.strike]).toEqual([true, false, true])
    out = setSlotTypo(out, 't0', { italic: false, strike: false }, parse)
    const off = slotTypos(out, parse).t0!
    expect([off.italic, off.underline, off.strike]).toEqual([false, false, false])
    expect(out).not.toContain('text-decoration')
    expect(out).not.toContain('font-style')
  })

  it('段落间距和左右边距写在文字块上，外边距简写会被拆开保留其他边', () => {
    const html = '<p style="margin: 4px 0px 13px; font-size: 14px">正文第一段落内容在这里。</p>'
    const out = setSlotTypo(html, 't0', { paraSpacing: 8, sideMargin: 10 }, parse)
    const t = slotTypos(out, parse).t0!
    expect(t.paraSpacing).toBe(8)
    expect(t.sideMargin).toBe(10)
    expect(out).toContain('margin-top: 4px')
    expect(out).not.toContain('13px')
    expect(out).not.toMatch(/margin:\s/)
  })

  it('行距写在块上，只影响这一段，旁边的段落不动', () => {
    const html = '<section><p style="font-size: 14px">第一段正文内容在这里呢。</p><p style="font-size: 14px">第二段正文内容在这里呢。</p></section>'
    const out = setSlotTypo(html, 't1', { lineHeight: 1.5 }, parse)
    const t = slotTypos(out, parse)
    expect(t.t1!.lineHeight).toBe(1.5)
    expect(t.t0!.lineHeight).toBeNull()
  })

  it('数值超出范围时收到范围内；传 null 恢复默认', () => {
    const html = '<p style="font-size: 14px">正文第一段落内容在这里。</p>'
    expect(setSlotTypo(html, 't0', { size: 200 }, parse)).toContain('font-size: 96px')
    expect(setSlotTypo(html, 't0', { size: 1 }, parse)).toContain('font-size: 8px')
    const spaced = setSlotTypo(html, 't0', { letterSpacing: 3, sideMargin: 6 }, parse)
    const reset = setSlotTypo(spaced, 't0', { letterSpacing: null, sideMargin: null }, parse)
    expect(reset).not.toContain('letter-spacing')
    expect(reset).not.toContain('margin-left')
  })

  it('图形里的文字不提供样式，也不会被改', () => {
    const html = '<svg viewBox="0 0 100 20"><text x="0" y="10" font-size="6">图形里的文字</text></svg>'
    expect(slotTypos(html, parse).t0).toBeNull()
    expect(setSlotTypo(html, 't0', { size: 30 }, parse)).toBe(html)
  })
})

it('reads valid fractional CSS lengths and bare fractional line height from imported copy', () => {
  const html = '<p style="font-size:18px;line-height:.95;letter-spacing:-.5px;margin:0 .5px">节目介绍</p>'
  expect(slotTypos(html, parse).t0).toMatchObject({ size: 18, lineHeight: 0.95, letterSpacing: -0.5, paraSpacing: 0, sideMargin: 0.5 })
})

it('does not interpret nonzero unitless or relative CSS lengths as pixels', () => {
  const html = '<p style="font-size:2rem;line-height:1.2em;letter-spacing:.5;margin:0 1em">节目介绍</p>'
  expect(slotTypos(html, parse).t0).toMatchObject({ size: null, lineHeight: null, letterSpacing: null, sideMargin: null })
})

it('turns off imported semantic italics while retaining both the wording and neighboring emphasis', () => {
  const html = '<section><p><em>原来的斜体正文</em><i>补充文字</i></p><p><em>相邻段落</em></p></section>'
  const edited = setSlotTypo(html, 't0', { italic: false }, parse)
  const doc = parse(edited)
  expect(doc.querySelector('p')?.textContent).toBe('原来的斜体正文补充文字')
  expect([...doc.querySelectorAll('p:first-child em, p:first-child i')].map(el => (el as HTMLElement).style.fontStyle)).toEqual(['normal', 'normal'])
  expect(slotTypos(edited, parse)).toMatchObject({ t0: { italic: false }, t1: { italic: true } })
  expect(setSlotTypo(edited, 't0', { italic: true }, parse)).not.toContain('font-style: normal')
})

it('honors explicitly upright imported text and supports styling a loose text slot', () => {
  expect(slotTypos('<em style="font-style:normal">显式正体</em>', parse).t0?.italic).toBe(false)
  const html = '散落标题<p>相邻正文</p>'
  const styled = setSlotTypo(html, 't0', { size: 18, lineHeight: 1.7, paraSpacing: 9 }, parse)
  expect(slotTypos(styled, parse)).toMatchObject({ t0: { size: 18, lineHeight: 1.7, paraSpacing: 9 }, t1: { size: null, lineHeight: null } })
})

it('converts imported pixel line heights using the actual font size or browser default', () => {
  const html = '<p style="font-size:20px;line-height:30px;letter-spacing:normal;margin:2px 3px 4px 5px">活动导语</p><p style="line-height:24px">活动正文</p><p style="line-height:normal">活动后记</p>'
  expect(slotTypos(html, parse)).toMatchObject({
    t0: { size: 20, lineHeight: 1.5, letterSpacing: 0, paraSpacing: 4, sideMargin: null },
    t1: { size: null, lineHeight: 1.5 },
    t2: { lineHeight: null },
  })
})

it('resets imported font and spacing settings without clearing the neighboring paragraph or top margin', () => {
  const html = '<p style="font-size:18px;line-height:29px;margin:7px 9px 11px">本段正文</p><p style="font-size:17px;line-height:2">相邻正文</p>'
  const clean = setSlotTypo(html, 't0', { size: null, lineHeight: null, paraSpacing: null }, parse)
  expect(slotTypos(clean, parse)).toMatchObject({
    t0: { size: null, lineHeight: null, paraSpacing: null, sideMargin: 9 },
    t1: { size: 17, lineHeight: 2 },
  })
  expect(parse(clean).querySelector('p')?.style.marginTop).toBe('7px')
  expect(parse(clean).querySelector('p')?.textContent).toBe('本段正文')
})

it('reads explicit decoration and inherited oblique styles in imported paragraphs', () => {
  const html = '<p style="font-style:oblique;text-decoration-line:underline line-through"><span style="font-style:inherit">导入的活动说明</span></p>'
  expect(slotTypos(html, parse).t0).toMatchObject({ italic: true, underline: true, strike: true })
})

it.each([
  ['1em auto 12px', '1em', 'auto', '12px', 'auto'],
  ['2% 5px 12px 3rem', '2%', '5px', '12px', '3rem'],
  ['calc(1em + 2px) auto 12px 4%', 'calc(1em + 2px)', 'auto', '12px', '4%'],
])('preserves untouched imported margin sides in %s when changing paragraph spacing', (margin, top, right, bottom, left) => {
  const html = `<p style="margin:${margin};color:#222">活动正文</p><p style="margin:6px">相邻正文</p>`
  expect(slotTypos(html, parse).t0?.paraSpacing).toBe(Number.parseFloat(bottom))
  const changed = setSlotTypo(html, 't0', { paraSpacing: 18 }, parse)
  const [edited, adjacent] = Array.from(parse(changed).querySelectorAll('p'))
  expect(edited.style.marginTop).toBe(top)
  expect(edited.style.marginRight).toBe(right)
  expect(edited.style.marginLeft).toBe(left)
  expect(edited.style.marginBottom).toBe('18px')
  expect(edited.style.color).toBe('rgb(34, 34, 34)')
  expect(adjacent.getAttribute('style')).toBe('margin:6px')
})

it('reads effective shorthand and preserves important sides when resetting horizontal margins', () => {
  const html = '<p style="margin-left:99px; margin:1em auto 12px !important; margin-top:6px">活动正文</p>'
  const next = setSlotTypo(html, 't0', { sideMargin: null }, parse)
  const p = parse(next).querySelector('p')!
  expect(p.style.marginLeft).toBe('')
  expect(p.style.marginRight).toBe('')
  expect(p.style.marginTop).toBe('1em')
  expect(p.style.getPropertyPriority('margin-top')).toBe('important')
  expect(p.style.marginBottom).toBe('12px')
})

it('keeps a custom-property margin shorthand while overriding or resetting just one side', () => {
  const html = '<p style="--card-space:1em auto 12px;margin:var(--card-space) !important;color:#222">活动正文</p>'
  const changed = setSlotTypo(html, 't0', { paraSpacing: 18 }, parse)
  expect(changed).toContain('margin:var(--card-space) !important')
  expect(changed).toContain('margin-bottom: 18px !important')
  expect(slotTypos(changed, parse).t0?.paraSpacing).toBe(18)
  const reset = setSlotTypo(changed, 't0', { paraSpacing: null }, parse)
  expect(reset).toContain('margin:var(--card-space) !important')
  expect(reset).toContain('margin-bottom: initial !important')
  expect(slotTypos(reset, parse).t0?.paraSpacing).toBeNull()
})
