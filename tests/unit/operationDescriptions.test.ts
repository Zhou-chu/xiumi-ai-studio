import { expect, it } from 'vitest'
import { createBlock } from '../../src/core/blocks'
import { describeOp, summarize } from '../../src/core/operationDescriptions'
import { textToRich } from '../../src/core/richtext'
import type { Block, Doc, DocOp } from '../../src/core/types'

const paragraph = createBlock('paragraph', { content: textToRich('活动正文') })
const box = createBlock('box', { title: '活动日程', children: [paragraph] })
const doc: Doc = { id: 'review', title: '旧标题', author: '', digest: '', themeId: 'tsinghua', blocks: [box], createdAt: 1, updatedAt: 1 }

const operations: Array<[string, DocOp, ReturnType<typeof describeOp>]> = [
  ['insertion', { op: 'insert', index: 1, block: paragraph }, { title: '在第 2 位插入 paragraph', after: '活动正文' }],
  ['nested edit', { op: 'update', id: paragraph.id, props: { content: textToRich('确认后的正文') } }, { title: '修改 paragraph「活动正文」', before: '活动正文', after: '确认后的正文' }],
  ['missing edit', { op: 'update', id: 'missing', props: {} }, { title: '修改 ', before: '', after: '' }],
  ['nested removal', { op: 'remove', id: paragraph.id }, { title: '删除 paragraph「活动正文」', before: '活动正文' }],
  ['missing removal', { op: 'remove', id: 'missing' }, { title: '删除 ', before: '' }],
  ['root move', { op: 'move', id: box.id, to: 2 }, { title: '移动 box「活动日程；活动正文」 到第 3 位' }],
  ['theme', { op: 'setTheme', themeId: 'mono' }, { title: '切换主题为 mono' }],
  ['metadata', { op: 'setMeta', title: '活动回顾', digest: '', author: '编辑部' }, { title: '修改文章信息', after: '活动回顾 / 编辑部' }],
]

it.each(operations)('shows %s without mutating the live editor document', (_name, op, projection) => {
  const before = structuredClone(doc)
  expect(describeOp(doc, op)).toEqual(projection)
  expect(doc).toEqual(before)
})

const image = { src: 'https://example.com/activity.jpg' }
const summaries: Array<[Block, string]> = [
  [paragraph, '活动正文'],
  [createBlock('card', { title: '提醒', content: textToRich('带学生证') }), '提醒：带学生证'],
  [createBlock('imageText', { title: '', content: textToRich('合影简介') }), '合影简介'],
  [createBlock('image', { caption: '活动照' }), '图片 活动照'],
  [createBlock('gallery', { images: [image, image], columns: 2, caption: '合照' }), '2 张图，2 列 合照'],
  [createBlock('timeline', { items: [{ time: '09:00', title: '集合', desc: '' }, { time: '10:00', title: '入场', desc: '' }] }), '09:00 集合；10:00 入场'],
  [createBlock('table', { headers: ['组别', '人数'], rows: [['甲组', '3'], ['乙组', '4']] }), '组别 | 人数\n甲组 | 3\n乙组 | 4'],
  [createBlock('divider', { variant: 'dots' }), '分割 dots'],
  [createBlock('box', { title: '', children: [paragraph] }), '活动正文'],
  [createBlock('carousel', { pics: [{ image, caption: '合影' }, { image, caption: '' }, { caption: '预留位置' }] }), '轮播 2 张图 合影 / 预留位置'],
  [createBlock('photos', { count: 2, pics: [{ image, caption: '' }, { image, caption: '现场' }] }), '2 张图 现场'],
  [createBlock('frame', { caption: '开幕', label: '图一' }), '图片框 开幕 · 图一'],
  [createBlock('html', { label: '原文', html: '<p> 第一段 </p><p> 第二段 </p>' }), '原文：第一段 第二段'],
  [createBlock('quote', { text: '共同学习', source: '分享嘉宾' }), '共同学习 · 分享嘉宾'],
]

it.each(summaries)('projects $type into a readable operation summary', (block, description) => {
  expect(summarize(block)).toBe(description)
})
