// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBlock } from '../../src/core/blocks'
import { parseCopy } from '../../src/core/copy'
import type { SampleChoice } from '../../src/core/templateCheck'
import type { Template } from '../../src/editor/api'
import { fitOf, soloKit, TemplateCheck } from '../../src/editor/TemplateCheck'

const body = createBlock('paragraph')
const decor = createBlock('html', { html: '<section><p>2025 迎新晚会特别报道</p><img src="https://mmbiz.qpic.cn/old/640?wx_fmt=jpeg"></section>', label: '旧装饰' })
const template: Template = {
  id: 'review', name: '测试模板', createdAt: 1, blocks: [decor, body],
  roles: { [decor.id]: 'topDecor', [body.id]: 'body' },
  memory: { kit: { cover: 'none' } },
}
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('模板体检的实际操作', () => {
  it('无文案时等待内容，不把模板标为不合适；已选中时不要求再次选择', async () => {
    const close = vi.fn()
    await act(async () => root.render(<TemplateCheck template={template} copy={parseCopy('')} units={[]} images={[]}
      captions={[]} comps={[]} picked sampleChoice={{}} onSample={vi.fn()} onPick={vi.fn()} onClose={close} />))
    expect(host.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('模板体检 · 测试模板')
    expect(host.textContent).toContain('先在文本框里粘贴文案')
    expect(host.querySelector('[data-testid="fit-verdict"]')).toBeNull()
    expect(host.querySelector('[data-testid="check-pick"]')).toBeNull()
    expect(fitOf(soloKit(template, []), [])).toBeNull()
    await act(async () => host.querySelector<HTMLButtonElement>('.modal-actions button')?.click())
    expect(close).toHaveBeenCalledOnce()
  })

  it('明确区分模板缺项与记住的跳过，提示残图，并允许改选要删的示例文字', async () => {
    const pick = vi.fn()
    const copy = parseCopy('# 科技节\n## 开幕\n### 交流\n本次活动在报告厅举行。')
    const units = [{ key: 'photos', photos: [0, 1], grouped: true }]
    const images = [{ src: '/media/a.jpg', alt: '甲' }, { src: '/media/b.jpg', alt: '乙' }]
    function Review() {
      const [sampleChoice, setChoice] = useState<SampleChoice>({})
      return <TemplateCheck template={template} copy={copy} units={units} images={images}
        captions={[]} comps={[]} picked={false} sampleChoice={sampleChoice}
        onSample={(sample, clear) => setChoice({ [sample.text]: clear ? 'clear' : 'keep' })}
        onPick={pick} onClose={vi.fn()} />
    }
    await act(async () => root.render(<Review />))
    expect(host.querySelector('[data-testid="check-need-cover"]')?.textContent).toContain('你上次选了不使用')
    expect(host.querySelector('[data-testid="check-need-h2"]')?.className).toBe('missing')
    expect(host.querySelector('[data-testid="check-need-body"]')?.textContent).toContain('✓')
    expect(host.textContent).toContain('2 张一组')
    expect(host.querySelector('[data-testid="check-photos"]')?.textContent).toContain('1 张')
    const sample = host.querySelector<HTMLInputElement>('[data-testid="sample-clear"]')
    expect(sample?.checked).toBe(true)
    await act(async () => sample?.click())
    expect(sample?.checked).toBe(false)
    expect(host.querySelector('[data-testid="sample"]')?.textContent).toContain('你选了保留')
    await act(async () => sample?.click())
    expect(host.querySelector('[data-testid="sample"]')?.textContent).toContain('你选了清掉')
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="check-pick"]')?.click())
    expect(pick).toHaveBeenCalledOnce()
  })
})
