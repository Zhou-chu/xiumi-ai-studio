// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { preserveAdjacentText, restoreTextRange, textRangeWithinRegion, styledSelectionHtml } from '../../src/editor/importedTextSelection'

function fixture(html: string, first: string, last = first) {
  const root = document.createElement('div')
  root.innerHTML = html
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  const start = nodes.find(node => node.data === first)!
  const end = nodes.find(node => node.data === last)!
  const range = document.createRange()
  range.setStart(start, 0)
  range.setEnd(end, end.length)
  return { root, range }
}

it('only paints the selected text runs without changing existing live markup and unrelated styles', () => {
  const html = '<p><strong style="font-size: 14px; color: red">alpha</strong><em>beta</em> end</p><p>next</p>'
  const { root, range } = fixture(html, 'alpha', 'beta')
  const styled = styledSelectionHtml(root, range, 'fontSize', '24px')
  expect(root.innerHTML).toBe(html)
  const clone = document.createElement('div')
  clone.innerHTML = styled ?? ''
  expect(clone.textContent).toBe('alphabeta')
  expect(clone.querySelector('strong')?.style.color).toBe('red')
  expect(clone.querySelector('strong')?.style.fontSize).toBe('')
  expect([...clone.querySelectorAll('span')].map(span => span.style.fontSize)).toEqual(['24px', '24px'])
  expect(styledSelectionHtml(root, range, 'fontSize', '8rem')).toBeNull()
})

it.each([
  ['<p>one</p><p>two</p>', 'one', 'two'],
  ['<table><tbody><tr><td>one</td><td>two</td></tr></tbody></table>', 'one', 'two'],
  ['<p>one<img src="/media/test.png">two</p>', 'one', 'two'],
  ['<svg xmlns="http://www.w3.org/2000/svg"><text>one</text></svg>', 'one', 'one'],
  ['<p>one</p><span>two</span>', 'one', 'two'],
])('refuses formatting across structural boundaries: %s', (html, start, end) => {
  const { root, range } = fixture(html, start, end)
  expect(textRangeWithinRegion(root, range)).toBe(false)
  expect(styledSelectionHtml(root, range, 'fontFamily', 'Arial, sans-serif')).toBeNull()
})

it('restores a selection to the next text region at an exact text boundary', () => {
  const { root } = fixture('<p>first</p><p><span>second</span></p>', 'second')
  const range = restoreTextRange(root, 'first'.length, 'second'.length)
  expect(range.toString()).toBe('second')
  expect(textRangeWithinRegion(root, range)).toBe(true)
})

it('includes adjoining whitespace in the undoable edit without applying the style to it', () => {
  const { range } = fixture('<p>before chosen after</p>', 'before chosen after')
  range.setStart(range.startContainer, 7)
  range.setEnd(range.endContainer, 13)
  const edit = preserveAdjacentText(range, '<span style="font-size:24px">chosen</span>')!
  expect(range.toString()).toBe('chosen')
  expect(edit.range.toString()).toBe('e chosen a')
  const holder = document.createElement('div')
  holder.innerHTML = edit.html
  expect(holder.textContent).toBe('e chosen a')
  expect(holder.querySelector('span[style*="24px"]')?.textContent).toBe('chosen')
})

it('restores a collapsed caret at the start of the following paragraph', () => {
  const { root } = fixture('<p>第一段</p><p><strong>第二段</strong></p>', '第二段')
  const caret = restoreTextRange(root, 3, 0)
  expect(caret.collapsed).toBe(true)
  expect(caret.startContainer.textContent).toBe('第二段')
  expect(caret.startOffset).toBe(0)
})

it('applies font family without clearing selected text size or styling its neighbor', () => {
  const { root, range } = fixture('<p><font face="Georgia" size="4"><em style="font-size:20px">正文</em></font>未选</p>', '正文')
  const clone = document.createElement('div')
  clone.innerHTML = styledSelectionHtml(root, range, 'fontFamily', 'Arial, sans-serif') ?? ''
  expect(clone.textContent).toBe('正文')
  expect(clone.querySelector('font')?.getAttribute('face')).toBeNull()
  expect(clone.querySelector('font')?.getAttribute('size')).toBe('4')
  expect(clone.querySelector('em')?.style.fontSize).toBe('20px')
  expect(clone.querySelector('span')?.style.fontFamily).toBe('Arial, sans-serif')
  expect(root.textContent).toBe('正文未选')
})

it.each([
  ['<p><a href="#">正文</a></p>', '正文', '正文'],
  ['<p><span id="reference">正文</span></p>', '正文', '正文'],
  ['<p><small>正文</small></p>', '正文', '正文'],
  ['<p>one<code>sample</code>two</p>', 'one', 'two'],
  ['<p>   </p>', '   ', '   '],
])('keeps special markup and blank selections out of text formatting: %s', (html, first, last) => {
  const { root, range } = fixture(html, first, last)
  expect(textRangeWithinRegion(root, range)).toBe(false)
  expect(styledSelectionHtml(root, range, 'fontSize', '24px')).toBeNull()
})

it('leaves a protected neighbor and the surrounding whitespace untouched', () => {
  const { root, range } = fixture('<p><code>引用</code>  正文 下一段</p>', '  正文 下一段')
  range.setStart(range.startContainer, 2)
  range.setEnd(range.endContainer, 4)
  expect(textRangeWithinRegion(root, range)).toBe(true)
  expect(preserveAdjacentText(range, '<span>正文</span>')).toBeNull()
  expect(root.textContent).toBe('引用  正文 下一段')
})

it('preserves single spaces between normal neighboring spans and the chosen text', () => {
  const { range } = fixture('<p><strong>前文</strong> 正文 <em>后文</em></p>', ' 正文 ')
  range.setStart(range.startContainer, 1)
  range.setEnd(range.endContainer, 3)
  const result = preserveAdjacentText(range, '<span>正文</span>')!
  expect(result.range.toString()).toBe(' 正文 ')
  const holder = document.createElement('div')
  holder.innerHTML = result.html
  expect(holder.textContent).toBe(' 正文 ')
  expect(holder.querySelectorAll('span[style*="pre-wrap"]')).toHaveLength(2)
})

it('does not split the Unicode characters beside a formatted text run', () => {
  const text = '🌱 正文 📷'
  const { range } = fixture('<p>' + text + '</p>', text)
  range.setStart(range.startContainer, 3)
  range.setEnd(range.endContainer, 5)
  const result = preserveAdjacentText(range, '<span>正文</span>')!
  expect(result.range.toString()).toBe(text)
  const holder = document.createElement('div')
  holder.innerHTML = result.html
  expect(holder.textContent).toBe(text)
})
