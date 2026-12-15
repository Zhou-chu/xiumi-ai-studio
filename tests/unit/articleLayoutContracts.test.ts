import { describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'
import { blockLabel, coerceProps, normalizeBlocks } from '../../src/core/blocks'
import { buildDoc, ImagePool, RECIPES } from '../../src/core/layouts'
import type { Outline } from '../../src/core/outline'
import { analyzeStyle, themeFromReport } from '../../src/core/styleExtract'

const article: Outline = {
  title: '校园开放日', subtitle: '从实验室到校园', kicker: '校园活动', meta: '秋季',
  intro: ['这是一段导语。'], sections: [], highlights: ['实验室参观', '学生交流'],
  ending: { text: '感谢参与', author: '活动组', note: '' },
}
const images = (n: number) => Array.from({ length: n }, (_, i) => ({ src: `/photos/photo-${i}.jpg`, alt: `photo-${i}.jpg` }))
const recipe = (id: string) => RECIPES.find(value => value.id === id)!
const sections: Outline['sections'] = [
  { heading: '开场', paragraphs: ['同学们依次寻找负责接待的志愿者'.repeat(12) + '。活动正式开始。', '参观实验室', '记录交流要点'], quotes: [], timeline: [], people: [], imageRefs: ['photo-2.jpg'] },
  { heading: '总结', paragraphs: ['现场完成交流。'], quotes: [], timeline: [], people: [], imageRefs: ['photo-6.jpg'] },
]

describe('article layout fidelity', () => {
  it('takes cited photos by filename before falling back and never reuses a consumed photo', () => {
    const all = images(5)
    all[3].alt = '图注不等于文件名'
    const pool = new ImagePool(all)
    expect(pool.take(2, ['draft/photo-3.jpg', 'not-found.jpg', 'photo-1.jpg', 'photo-0.jpg'])).toEqual([all[3], all[1]])
    expect(pool.take(2, ['photo-1.jpg'])).toEqual([all[0], all[2]])
    expect(pool.rest()).toEqual([all[4]])
    expect(pool.one()).toBeUndefined()
    expect(all).toHaveLength(5)
  })

  it('preserves all paragraphs and chapter-specific photos in the long card layout', () => {
    const doc = buildDoc({ ...article, sections }, images(8), recipe('cards'), 'custom-theme')
    expect(doc.themeId).toBe('custom-theme')
    const mixed = doc.blocks.filter(block => block.type === 'imageText')
    expect(mixed.map(block => [block.props.image?.src, block.props.imagePosition])).toEqual([
      ['/photos/photo-2.jpg', 'left'], ['/photos/photo-6.jpg', 'right'],
    ])
    const copy = doc.blocks.flatMap(block => block.type === 'paragraph' || block.type === 'imageText' || block.type === 'card'
      ? JSON.stringify(block.props.content).split('"text":"').slice(1).map(part => part.split('"')[0])
      : []).join('')
    expect(copy).toContain(sections[0].paragraphs[0])
    expect(copy).toContain('参观实验室')
    expect(copy).toContain('记录交流要点')
    expect(doc.blocks.at(-1)).toMatchObject({ type: 'ending', props: { author: '活动组' } })
  })

  it.each([
    ['narrative', 2, 1], ['narrative', 4, 2],
    ['cards', 2, 1], ['cards', 4, 2], ['photo', 2, 1], ['photo', 3, 2], ['photo', 4, 3],
  ] as const)('shows %s surplus photos using %s total photos and %s columns', (id, count, columns) => {
    const assets = images(count)
    const doc = buildDoc(article, assets, recipe(id))
    expect(doc.blocks[0]).toMatchObject({ type: 'cover', props: { image: assets[0] } })
    expect(doc.blocks.find(block => block.type === 'gallery')).toMatchObject({ props: { columns, images: assets.slice(1) } })
  })

  it('keeps a full chapter and a final gallery in the photo recipe without reusing the cover', () => {
    const doc = buildDoc({ ...article, sections }, images(11), recipe('photo'))
    const galleries = doc.blocks.filter(block => block.type === 'gallery')
    expect(galleries.map(block => block.props.columns)).toEqual([3, 3])
    const used = doc.blocks.flatMap(block => block.type === 'gallery' ? block.props.images : block.type === 'cover' || block.type === 'image' ? [block.props.image] : [])
    expect(used).toHaveLength(11)
    expect(new Set(used.map(photo => photo?.src)).size).toBe(11)
  })
})

describe('imported style and document boundaries', () => {
  it('extracts supported relative units and pixel line heights, not text or image data', () => {
    const dom = new JSDOM(`<p style="font-size:1em;line-height:30px;broken;border-radius:60px;background:#ddeeff">活动正文</p>
    <p style="font-size:12pt;line-height:normal;margin-bottom:16px;border-radius:6px">会场导语</p>
    <p style="font-size:1.6rem;line-height:48px;background-color:#fefefe">正文说明</p><img src="/photos/synthetic.jpg">`)
    try {
      const report = analyzeStyle(dom.window.document)
      expect(report.fontSizes.map(entry => entry.size)).toEqual([15, 16, 24])
      expect(report).toMatchObject({ lineHeight: 2, paragraphSpacing: 16, radius: 6, traits: { pill: 1, images: 1 } })
      expect(themeFromReport(report, '活动主题')).toMatchObject({ name: '活动主题', fontSize: 15, cardVariant: 'fill' })
      expect(JSON.stringify(report)).not.toMatch(/会场导语|synthetic.jpg/)
    } finally { dom.window.close() }
  })
  it.each([
    [{ pill: 3 }, 'pill', 'mark', 'line'],
    [{ borderLeft: 3 }, 'bar', 'line', 'line'],
    [{ centered: 7 }, 'underline', 'center', 'ornament'],
  ] as const)('selects the matching original layout style from a reference trait', (traits, headingVariant, quoteVariant, dividerVariant) => {
    const report = { sampleCount: 4, colors: [{ color: '#2e51ad', count: 5 }, { color: '#e87224', count: 4 }], backgrounds: [],
      fontSizes: [{ size: 16, count: 5 }], lineHeight: 1.8, letterSpacing: 0.5, paragraphSpacing: 16, radius: 4,
      traits: { borderLeft: 0, pill: 0, centered: 0, images: 0, tables: 0, ...traits } }
    expect(themeFromReport(report, '活动')).toMatchObject({ headingVariant, quoteVariant, dividerVariant, colors: { primary: '#2e51ad', accent: '#e87224' } })
  })

  it('restores older project blocks with optional metadata and rolls invalid fields back to defaults', () => {
    expect(normalizeBlocks(null)).toEqual([])
    expect(coerceProps('cover', { image: { src: '' } }, true)).toEqual({})
    expect(coerceProps('cover', { image: { src: '/photos/campus.jpg', width: '500', height: 360, assetId: 'asset-1', alt: '校园', displayWidth: 400 } }, true))
      .toEqual({ image: { src: '/photos/campus.jpg', width: 500, height: 360, assetId: 'asset-1', alt: '校园', displayWidth: 100 } })
    expect(coerceProps('html', { source: { kind: 'unknown', title: null, url: {}, account: '校园' } }, true)).toEqual({ source: { kind: 'other', title: '', url: '', account: '校园' } })
    expect(coerceProps('html', { source: 'old metadata' }, true)).toEqual({})
    expect(coerceProps('replay', null, true)).toEqual({})
    expect(normalizeBlocks([{ id: 'saved', type: 'html', props: { html: '<p>旧文章</p>' } }, { type: 'unknown' }])).toMatchObject([{ id: 'saved', type: 'html' }])
    expect(blockLabel(normalizeBlocks([{ type: 'html', props: { label: '' } }])[0])).toBe('原文片段')
  })
})
