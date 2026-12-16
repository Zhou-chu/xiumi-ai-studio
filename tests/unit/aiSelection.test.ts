import { describe, expect, it } from 'vitest'
import { editPrompt, resolveEditSelection, scopeEditResult } from '../../server/aiEdit'
const context = { blocks: [{ id: 'p1', type: 'paragraph', text: 'first' }, { id: 'p2', type: 'paragraph', text: 'second' }] }
describe('selected AI edits', () => {
  it('identifies the selected block explicitly in the prompt', () => {
    expect(editPrompt(context, '润色这段', 'p2')).toContain('仅修改选中模块 p2')
  })
  it('rejects stale selection rather than silently editing the full document', () => {
    expect(() => editPrompt(context, '润色', 'missing')).toThrow('选中的模块已不存在')
  })
  it('rejects whole-document and other-block operations in selection mode', () => {
    expect(() => scopeEditResult({ ops: [{ op: 'update', id: 'p1' }] }, 'p2')).toThrow('超出选中模块范围')
    expect(() => scopeEditResult({ ops: [{ op: 'setTheme', themeId: 'new' }] }, 'p2')).toThrow('超出选中模块范围')
  })
  it('preserves selected updates and allows full-document mode explicitly', () => {
    const result = { ops: [{ op: 'update', id: 'p2', props: { content: 'new' } }] }
    expect(scopeEditResult(result, 'p2')).toEqual(result)
    expect(scopeEditResult({ ops: [{ op: 'setTheme' }] })).toEqual({ ops: [{ op: 'setTheme' }] })
  })
})

describe('shared selection request contract', () => {
  const focused = { ...context, focus: { ids: ['p1', 'p2'] } }
  it('accepts the upstream array and the fork positional array as the same selected union', () => {
    expect(resolveEditSelection(focused, undefined, ['p1', 'p2'])).toEqual(['p1', 'p2'])
    expect(resolveEditSelection(focused, ['p2', 'p1'])).toEqual(['p2', 'p1'])
    expect(resolveEditSelection(focused, 'p1', ['p1', 'p2'])).toEqual(['p1', 'p2'])
    expect(resolveEditSelection({ focus: { id: 'p1' } })).toBe('p1')
  })
  it('rejects inconsistent, ambiguous and empty selection data', () => {
    expect(() => resolveEditSelection(focused, ['p1', 'p2'], ['p1'])).toThrow('无效的选中模块')
    expect(() => resolveEditSelection(focused, undefined, ['p1', 'p1'])).toThrow('无效的选中模块')
    expect(() => resolveEditSelection({ focus: { id: 'p1' } }, undefined, ['p1', 'p2'])).toThrow('无效的选中模块')
    expect(() => resolveEditSelection(focused, 'p1')).toThrow('无效的选中模块')
    expect(() => resolveEditSelection(undefined, undefined, [])).toThrow('无效的选中模块')
  })
})
