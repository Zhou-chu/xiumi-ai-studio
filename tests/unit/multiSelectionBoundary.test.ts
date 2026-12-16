import { describe, it, expect } from 'vitest'
import { collectArticleImages } from '../../src/core/articleImages'
import { richToPlain } from '../../src/core/richtext'
import { aiContext } from '../../src/core/quickActions'
import { applyOps, limitToSelection, validateOp } from '../../src/core/ops'
import { editPrompt, scopeEditResult } from '../../server/aiEdit'
const doc: any = { title: 'title', themeId: 'classic', blocks: [{ id: 'box', type: 'box', props: { children: [{ id: 'a', type: 'paragraph', props: { content: 'selected' } }, { id: 'secret', type: 'paragraph', props: { content: 'PRIVATE SIBLING' } }] } }, { id: 'b', type: 'paragraph', props: { content: 'second' } }] }
describe('multi-selection boundaries', () => {
  it('sends exactly selected children without parent/sibling context', () => {
    const ctx = aiContext(doc, ['a', 'b'])
    expect(ctx.blocks.map(b => b.id)).toEqual(['a', 'b'])
    expect(JSON.stringify(ctx)).not.toContain('PRIVATE SIBLING')
  })
  it('rejects an entire mixed batch and invalid explicit selections', () => {
    const good = [{ op: 'update', id: 'a' }, { op: 'update', id: 'b' }]
    expect(limitToSelection(doc, ['a','b'], good).ops).toEqual(good)
    expect(limitToSelection(doc, ['a','b'], [...good,{ op:'update',id:'secret' }]).ops).toEqual([])
    expect(limitToSelection(doc, [], good).ops).toEqual([])
    expect(limitToSelection(doc, ['a','missing'], good).ops).toEqual([])
  })
  it('allows updating selected box children by id, while rejecting whole child-list replacements', () => {
    const update = { op: 'update', id: 'a', props: { content: '修订正文' } }
    const overwrite = { op: 'update', id: 'box', props: { children: [] } }
    const sibling = { op: 'update', id: 'b', props: { content: '未选中' } }
    const ctx = aiContext(doc, 'box')
    expect(limitToSelection(doc, 'box', [update]).ops).toEqual([update])
    expect(scopeEditResult({ ops: [update] }, 'box', ctx).ops).toEqual([update])
    expect(() => scopeEditResult({ ops: [update, overwrite] }, 'box', ctx)).toThrow('超出选中模块范围')
    expect(limitToSelection(doc, 'box', [update, overwrite]).ops).toEqual([])
    expect(limitToSelection(doc, 'box', [update, sibling]).ops).toEqual([])
    expect(() => scopeEditResult({ ops: [update, sibling] }, 'box', ctx)).toThrow('超出选中模块范围')
    expect(limitToSelection(doc, 'a', [update, { op: 'update', id: 'box' }]).ops).toEqual([])
  })
  it('keeps selected boxes and child selections unique and applies the agreed patch only', () => {
    const context = aiContext(doc, ['a', 'box'])
    expect(context.blocks.map(block => block.id)).toEqual(['box'])
    expect(context.focus).toEqual({ ids: ['a', 'box'] })
    const raw = { op: 'update', id: 'a', props: { content: '新段落' } }
    const result = scopeEditResult({ ops: [raw] }, ['a', 'box'], context)
    const ops = limitToSelection(doc, ['a', 'box'], result.ops).ops
    expect(ops).toEqual([raw])
    const validated = validateOp(doc, ops[0]).op
    expect(validated).toBeDefined()
    const next = applyOps(doc, [validated!])
    const [box] = next.blocks
    if (box.type !== 'box' || box.props.children[0].type !== 'paragraph') throw new Error('Expected the same box and paragraph')
    expect(richToPlain(box.props.children[0].props.content)).toBe('新段落')
    expect(box.props.children[1]).toBe(doc.blocks[0].props.children[1])
    expect(next.blocks[1]).toBe(doc.blocks[1])
    const duplicate = { ...doc, blocks: [...doc.blocks, doc.blocks[0].props.children[0]] }
    expect(limitToSelection(duplicate, 'box', [raw]).ops).toEqual([])
  })
  it('collects images only within the explicit union, never cover or siblings', () => {
    const images: any = { ...doc, cover: { src: 'cover' }, blocks: [{ id:'a', type:'image', props:{ src:'one' } },{ id:'b',type:'image',props:{src:'two'} },{ id:'secret',type:'image',props:{src:'private'} }] }
    expect(collectArticleImages(images, ['a','b'])).toEqual(['one','two'])
    expect(collectArticleImages(images, [])).toEqual([])
  })
  it('server checks every selected id and every returned operation', () => {
    const context = { blocks: [{ id:'a' },{ id:'b' }] }
    expect(() => editPrompt(context, 'edit', ['a','b'])).not.toThrow()
    expect(() => editPrompt(context, 'edit', ['a','missing'])).toThrow()
    expect(() => editPrompt(context, 'edit', [])).toThrow()
    expect(() => scopeEditResult({ ops:[{op:'update',id:'a'},{op:'remove',id:'b'}] }, ['a','b'])).toThrow()
    expect(scopeEditResult({ ops:[{op:'update',id:'a'}] }, ['a','b']).ops).toHaveLength(1)
  })
})
