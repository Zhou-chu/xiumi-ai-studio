import { afterEach, describe, expect, it, vi } from 'vitest'
import { JSDOM } from 'jsdom'
import { extractSlots, fillSlots, slotRawTexts, extractFrames, extractSingleFrames, backgroundPhotos, nestInto, setBackgroundPhoto, slotAligns, setSlotAlignment, removeBackgroundPhotos, skeleton, isPhotoSlot, fitOf, setSlotColor, slotColors, setSlotAlign, slotTypos, setSlotTypo, removeImage } from '../../src/core/slots'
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

describe('editing imported typography without changing neighboring content', () => {
  it('replaces nested legacy text paint and resets only the chosen slot', () => {
    const html = '<section><p id="target" style="color:#111111;padding:2px"><font color="#222222">活动纪要</font><span style="-webkit-text-fill-color:#333333">正文</span></p><p id="other" style="color:#444444">相邻段落</p></section>'
    expect(slotColors(html, parse)).toEqual({ t0: '#222222', t1: '#444444' })
    const replaced = setSlotColor(html, 't0', '#aabbcc', parse)
    expect(slotColors(replaced, parse)).toEqual({ t0: '#aabbcc', t1: '#444444' })
    expect(parse(replaced).querySelector('#target')?.getAttribute('style')).toContain('padding:2px')
    expect(parse(replaced).querySelector('font')?.hasAttribute('color')).toBe(false)
    expect(replaced).not.toContain('-webkit-text-fill-color')
    const reset = setSlotColor(replaced, 't0', null, parse)
    expect(slotColors(reset, parse)).toEqual({ t0: null, t1: '#444444' })
    expect(parse(reset).querySelector('#target')?.textContent).toBe('活动纪要正文')
  })

  it('uses SVG fill on SVG lettering but leaves its shape and ordinary article copy unchanged', () => {
    const html = '<svg><rect fill="#111111"></rect><text fill="#222222"><tspan style="fill:#333333">第一章简介</tspan></text></svg><p>文章其他段落</p>'
    expect(slotColors(html, parse)).toEqual({ t0: '#333333', t1: null })
    const edited = setSlotColor(html, 't0', '#abcdef', parse)
    expect(slotColors(edited, parse)).toEqual({ t0: '#abcdef', t1: null })
    const dom = parse(edited)
    expect(dom.querySelector('rect')?.getAttribute('fill')).toBe('#111111')
    expect(dom.querySelector('text')?.getAttribute('style')).toContain('fill: #abcdef')
    expect(dom.querySelector('tspan')?.hasAttribute('style')).toBe(false)
    expect(slotColors(setSlotColor(edited, 't0', null, parse), parse)).toEqual({ t0: null, t1: null })
  })

  it('wraps loose text without moving its image sibling, and refuses resets or edits without a text target', () => {
    vi.stubGlobal('DOMParser', new JSDOM('').window.DOMParser)
    const html = '活动照片<img src="/media/one.jpg"><p>其他内容</p>'
    expect(setSlotColor(html, 't0', null)).toBe(html)
    expect(setSlotColor(html, 'i0', '#abcdef')).toBe(html)
    expect(setSlotColor(html, 't0', 'not a color')).toBe(html)
    const painted = setSlotColor(html, 't0', '#abcdef')
    const doc = parse(painted)
    expect(doc.querySelector('body > span')?.textContent).toBe('活动照片')
    expect(doc.querySelector('body > span + img')?.getAttribute('src')).toBe('/media/one.jpg')
    expect(slotColors(painted, parse)).toEqual({ t0: '#abcdef', t1: null })
  })

  it.each([
    ['left', '0', 'auto'], ['center', 'auto', 'auto'],
    ['right', 'auto', '0'], ['justify', '0', 'auto'],
  ] as const)('positions a lone fixed-width title for %s without affecting another article section', (align, left, right) => {
    const html = '<article><header><p style="width:180px">活动标题</p></header><footer>原有页脚</footer></article>'
    const out = setSlotAlign(html, 't0', align, parse)
    const doc = parse(out)
    const title = doc.querySelector('header > p') as HTMLElement
    expect(title.style.marginLeft).toBe(left === '0' ? '0px' : left)
    expect(title.style.marginRight).toBe(right === '0' ? '0px' : right)
    expect(slotAligns(out, parse).t0.align).toBe(align)
    expect(doc.querySelector('footer')?.hasAttribute('style')).toBe(false)
  })

  it('reads fixed CSS line spacing and respects asymmetric margins in editable text', () => {
    const html = '<p style="font-size:20px;line-height:30px;margin:8px 12px 16px 24px;letter-spacing:normal">第一段正文</p><p style="line-height:24px;letter-spacing:0.5px">第二段正文</p>'
    expect(slotTypos(html, parse)).toMatchObject({
      t0: {size:20,lineHeight:1.5,paraSpacing:16,sideMargin:null,letterSpacing:0},
      t1: {size:null,lineHeight:1.5,letterSpacing:0.5},
    })
  })

  it('removes a decorative sticker alone, keeping the caption and neighboring photo', () => {
    const html = '<article><figure><img src="/media/badge.gif"><figcaption>活动说明</figcaption></figure><img src="/media/photo.jpg"></article>'
    expect(removeImage(html, 4, parse)).toBe(html)
    const result = parse(removeImage(html, 0, parse))
    expect(result.querySelector('figcaption')?.textContent).toBe('活动说明')
    expect([...result.querySelectorAll('img')].map(img => img.getAttribute('src'))).toEqual(['/media/photo.jpg'])
  })
})

it('removes only the selected decorative image and ignores a stale image index', () => {
  const html = '<section><p>活动图注</p><img src="/media/decor.png" style="width:12%"><img src="/media/campus.jpg" width="300" height="200"></section>'
  expect(removeImage(html, 9, parse)).toBe(html)
  const doc = parse(removeImage(html, 0, parse))
  expect(doc.querySelector('p')?.textContent).toBe('活动图注')
  expect([...doc.images].map(img => img.getAttribute('src'))).toEqual(['/media/campus.jpg'])
})

it('keeps a repeated slideshow photo synchronized without replacing a different photo or a caption background', () => {
  const photo = (source: string, text = '') => `<section style="background-image:url(${source})">${text}</section>`
  const old = '/media/slideshow.jpg'
  const html = [photo(old), photo('/media/other.jpg'), photo(old), photo(old, '相邻标题')].join('')
  expect(backgroundPhotos(html, parse)).toEqual([{ src: old, count: 2 }, { src: '/media/other.jpg', count: 1 }])
  const next = setBackgroundPhoto(html, old, { src: '/media/replacement.jpg' }, { parse, ratio: 1.5 })
  expect(backgroundPhotos(next, parse)).toEqual([
    { src: expect.stringContaining('/media/replacement.jpg?fit=100%3A150'), count: 2 },
    { src: '/media/other.jpg', count: 1 },
  ])
  const title = [...parse(next).querySelectorAll('section')].find(el => el.textContent === '相邻标题')
  expect(title?.getAttribute('style')).toContain(old)
  expect(backgroundPhotos('<p>没有背景图的普通正文</p>', parse)).toEqual([])
})

it.each([
  ['u', 'underline', 'line-through'],
  ['s', 'strike', 'underline'],
  ['del', 'strike', 'underline'],
  ['strike', 'strike', 'underline'],
] as const)('can turn off imported <%s> decoration without changing other typography', (tag, key, keep) => {
  const imported = `<p id="editable"><${tag} style="font-size:20px"><span style="text-decoration:${keep}">导入的活动标题文字</span></${tag}></p><p id="neighbor"><u>相邻内容</u></p>`
  const remaining = key === 'underline' ? 'strike' : 'underline'
  expect(slotTypos(imported, parse)).toMatchObject({t0: {[key]: true, [remaining]: true}})
  const result = setSlotTypo(imported, 't0', {[key]: false}, parse)
  const doc = parse(result)
  expect(slotTypos(result, parse)).toMatchObject({t0: {[key]: false, [remaining]: true}})
  expect(doc.querySelector('#editable')?.textContent).toBe('导入的活动标题文字')
  expect(doc.querySelector('#editable span')?.textContent).toBe('导入的活动标题文字')
  expect(doc.querySelector('#editable [style*="font-size"]')).not.toBeNull()
  expect(doc.querySelector('#neighbor')?.outerHTML).toBe('<p id="neighbor"><u>相邻内容</u></p>')
})

it('does not show the underline toggle as active when imported CSS already suppresses it', () => {
  const html = '<p><u style="text-decoration-line:none">活动正文</u></p>'
  expect(slotTypos(html, parse).t0?.underline).toBe(false)
})
