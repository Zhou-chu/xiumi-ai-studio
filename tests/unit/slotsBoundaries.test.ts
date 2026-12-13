import { afterEach, describe, expect, it, vi } from 'vitest'
import { JSDOM } from 'jsdom'
import { extractSlots, fillSlots, slotRawTexts, extractFrames, extractSingleFrames, backgroundPhotos, nestInto, setBackgroundPhoto, slotAligns, setSlotAlignment, removeBackgroundPhotos, skeleton, isPhotoSlot, fitOf } from '../../src/core/slots'
const parse=(s:string)=>new JSDOM(s).window.document
afterEach(()=>vi.unstubAllGlobals())
describe('slot DOM edge cases',()=>{
 it('handles missing image URLs, comments, narrow decor and preserved raw text',()=>{
  const s='<!--comment--> loose&nbsp;text <p><em>short</em><strong>longer title text</strong><br>next</p><img><img src="https://example.com/p.jpg" style="width:20%">'
  const slots=extractSlots(s,parse,true)
  expect(slots[0]).toMatchObject({kind:'text',text:' loose text '});expect(slots.filter(s=>s.kind==='image')).toHaveLength(2)
  expect(slots.at(-1)).toMatchObject({decor:true})
  expect(slotRawTexts(s,parse).t0).toBe('loose text')
  expect(extractSlots('<svg><text font-size="12px">注释</text></svg>',parse)[0]).toMatchObject({tight:true})
 })
 it('uses browser parser defaults and handles declared image aspect ratio',()=>{
  vi.stubGlobal('DOMParser',new JSDOM('').window.DOMParser)
  const s='<p>文字</p><img src="https://example.com/p.jpg" width="100" height="150">'
  expect(extractSlots(s)).toHaveLength(2);expect(slotRawTexts(s).t0).toBe('文字')
  expect(fillSlots(s,{i0:{src:'/media/new.jpg'}})).toContain('fit=100%3A150')
  expect(fillSlots(s,{t0:null,i0:'not-an-image'},{parse})).toContain('https://example.com/p.jpg')
  expect(isPhotoSlot({id:'i',kind:'image',src:'x',decor:false},{x:0.2})).toBe(false);expect(fitOf(20)).toBe('100:999')
 })
 it('edits loose text with whitespace spans and removes old nested text without losing images',()=>{
  expect(fillSlots('loose text<p>其他</p>',{t0:' a\n\n b '},{parse,preserveWhitespace:true})).toContain('<span>')
  const s='<p><span>短</span><strong>这是比较长的旧正文内容。</strong><br><img src="https://example.com/p.jpg"></p>'
  const out=fillSlots(s,{t0:'**新正文**\n第二段'},{parse,bold:false,split:false});expect(out).toContain('**新正文**');expect(out).not.toContain('短');expect(out).toContain('<img')
  expect(fillSlots('loose text',{t0:'**new**\n next'},{parse})).toBe('new next')
 })
 it('handles unattached body text nesting and safe image-background substitutions',()=>{
  expect(nestInto('一段足够长的裸文本内容，作为正文但是没有块级元素可以用作插入锚点。',[],{}, {parse})).toBeNull()
  expect(extractFrames('<img src="https://example.com/a.jpg">',{parse})).toEqual([])
  expect(extractFrames('<img src="https://example.com/a.jpg" style="border:1px solid #000">',{parse})).toHaveLength(1)
  const bg='<svg viewBox="0 0 100 50" style="background-image:url(/media/old.jpg)"></svg>'
  expect(setBackgroundPhoto(bg,'/media/old.jpg',{src:'javascript:bad'},{parse})).toBe(bg)
  expect(setBackgroundPhoto(bg,'/media/old.jpg',{src:'https://example.com/new.jpg'},{parse})).toContain('https://example.com/new.jpg')
  expect(setBackgroundPhoto('<section style="background-image:url(/media/old.jpg)"></section>','/media/old.jpg',{src:'/media/new.jpg'},{parse,ratio:1})).toContain('fit=100%3A100')
  const untouched='<p style="background-image:url(https://example.com/a.png)">Text</p>';expect(removeBackgroundPhotos(untouched,parse)).toEqual({html:untouched,removed:0})
 })
 it('reads logical alignment and updates inline-only slot hosts',()=>{
  for(const [align,want] of [['start','left'],['end','right'],['justify','justify']] as const)expect(slotAligns(`<p style="text-align:${align}">正文</p>`,parse).t0.align).toBe(want)
  expect(slotAligns('<section style="display:flex;justify-content:end"><p>正文</p></section>',parse).t0.align).toBe('right')
  expect(setSlotAlignment('<span>文字</span>','t0','right',parse)).toContain('text-align: right')
 })
})

describe('reusing a single-photo module from an imported article', () => {
  const photo = (id: string) => `<img src="/media/${id}.jpg" width="100" height="75">`
  const card = (id: string, caption: string) => `<figure data-id="${id}">${photo(id)}<figcaption>${caption}</figcaption></figure>`
  it('reuses each captioned photo without pulling in a neighboring photo or article paragraph', () => {
    const text = '这是正文内容，应当留在原来的文章中，不应被放进复用图片模块。'.repeat(3)
    const content = `<article><p>${text}</p><div>${card('a', '校园活动')}${card('b', '会议现场')}</div></article>`
    const frames = extractSingleFrames(content, { parse })
    expect(frames).toHaveLength(2)
    expect(frames[0]).toContain('校园活动')
    expect(frames[0]).not.toContain('/media/b.jpg')
    expect(frames[1]).toContain('会议现场')
    expect(frames[1]).not.toContain('这是正文')
  })

  it('keeps the short caption but leaves an enclosing long paragraph outside the frame', () => {
    const text = '正文资料仅供本篇阅读，不与单图模块一起复用。'.repeat(4)
    const frames = extractSingleFrames(`<article>${card('a', '校园活动')}<p>${text}</p></article>`, { parse })
    expect(frames).toHaveLength(1)
    expect(frames[0]).toContain('校园活动')
    expect(frames[0]).not.toContain('正文资料')
    expect(extractSingleFrames(photo('plain'), { parse })).toEqual([])
  })

  it('counts repeated carousel backgrounds once per source and preserves the surrounding text when removing photos', () => {
    const slide = (src: string) => `<svg viewBox="0 0 400 200" style="background-image:url(${src})"></svg>`
    const html = `<article><p>会议正文</p><section>${slide('/media/a.jpg')}${slide('/media/b.jpg')}${slide('/media/a.jpg')}</section></article>`
    expect(backgroundPhotos('<p>只有文字</p>', parse)).toEqual([])
    expect(backgroundPhotos(html, parse)).toEqual([{ src: '/media/a.jpg', count: 2 }, { src: '/media/b.jpg', count: 1 }])
    const updated = parse(setBackgroundPhoto(html, '/media/a.jpg', { src: '/media/replaced.jpg' }, { parse }))
    expect([...updated.querySelectorAll('svg')].map(el => el.getAttribute('style'))).toEqual([
      expect.stringContaining('/media/replaced.jpg?fit=100%3A50'),
      expect.stringContaining('/media/b.jpg'),
      expect.stringContaining('/media/replaced.jpg?fit=100%3A50'),
    ])
    const result = removeBackgroundPhotos(html, parse)
    expect(result.removed).toBe(1)
    expect(result.html).toBe('<article><p>会议正文</p></article>')
  })
})

it('detects, replaces and removes background-photo declarations regardless of CSS letter case', () => {
  const html = '<article><p>说明保留</p><section><svg viewBox="0 0 400 200" style="BACKGROUND-IMAGE: url(/media/old.jpg)"></svg></section></article>'
  expect(backgroundPhotos(html, parse)).toEqual([{ src: '/media/old.jpg', count: 1 }])
  const replacement = setBackgroundPhoto(html, '/media/old.jpg', { src: '/media/new.jpg' }, { parse })
  expect(backgroundPhotos(replacement, parse)).toEqual([{ src: '/media/new.jpg?fit=100%3A50&w=1080', count: 1 }])
  expect(removeBackgroundPhotos(html, parse)).toEqual({ html: '<article><p>说明保留</p></article>', removed: 1 })
  expect(skeleton(html, parse)).toBe(skeleton(html.replace('BACKGROUND-IMAGE', 'background-image').replace('old.jpg', 'other.jpg'), parse))
})

describe('cleaning up unused template photo slots', () => {
  const old = '<img src="/media/template.jpg" width="180" height="120">'
  it.each(['Field notes from Astana', 'Қош келдіңіз!', 'イベント記録', '2027', '⚡'])('preserves adjacent article text: %s', title => {
    const html = `<article><p>${title}</p><section><span>IMG 01</span>${old}</section></article>`
    const result = parse(fillSlots(html, { i0: '' }, { parse }))
    expect(result.querySelector('article > p')?.textContent).toBe(title)
    expect(result.querySelector('article > section')).toBeNull()
  })

  it('keeps a different photo and ordinary copy while removing the unused frame', () => {
    const html = `<article><p>Part II</p><section><span>Img\u00a003</span>${old}</section><figure><img src="/media/keep.jpg"></figure></article>`
    const result = parse(fillSlots(html, { i0: '' }, { parse }))
    expect(result.querySelector('p')?.textContent).toBe('Part II')
    expect(result.querySelector('section')).toBeNull()
    expect(result.querySelector('figure img')?.getAttribute('src')).toBe('/media/keep.jpg')
  })
})
