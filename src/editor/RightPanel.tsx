import { blockLabel } from '../core/blocks'
import { flatBlocks } from '../core/tree'
import { summarize } from '../core/operationDescriptions'
import './right-panel-properties.css'
import { useSelectionLifetime, useSelectionScope } from './useSelectionScope'
import { ArticleImageImport } from './ArticleImageImport'
import { isImageLibraryRequest } from '../core/articleImages'
import { UiIcon } from './UiIcon'
import { Help } from './Help'
import { useEffect, useMemo, useRef, useState } from 'react'
import { variantUrl } from '../core/compiler'
import { QUICK_ACTIONS, aiContext } from '../core/quickActions'
import { analyzeStyle, themeFromReport, type StyleReport } from '../core/styleExtract'
import { ARTICLE_FONTS, getTheme, hasPageBackground, PAGE_BACKGROUNDS, registerTheme, resolveTheme } from '../core/themes'
import type { Block, Doc, Theme, ThemeTokens } from '../core/types'
import { api, type AiStatus } from './api'
import { CoverDesigner } from './CoverDesigner'
import { readSuggestionPreference, saveSuggestionPreference } from './suggestionPreference'
import { SuggestionInput } from './SuggestionInput'
import { instructionSuggestions } from './suggestionQueue'
import { PropsForm } from './PropsForm'
import { selectedBlock, useStore } from './store'

type Tab = 'style' | 'theme' | 'ai' | 'reference'

function DocSettings() {
  const doc = useStore((s) => s.doc)
  const set = useStore((s) => s.setDocFields)
  const [designing, setDesigning] = useState(false)
  return (
    <div className="props-form">
      <h4>文章信息</h4>
      <label className="field"><span>标题（≤64 字）</span><input value={doc.title} maxLength={64} onChange={(e) => set({ title: e.target.value }, 'title')} /></label>
      <label className="field"><span>作者（≤16 字）</span><input value={doc.author} maxLength={16} onChange={(e) => set({ author: e.target.value }, 'author')} /></label>
      <label className="field"><span>摘要（≤120 字）</span><textarea rows={3} maxLength={120} value={doc.digest} onChange={(e) => set({ digest: e.target.value }, 'digest')} /></label>
      <div className="field">
        <span>公众号封面（2.35:1）</span>
        {doc.cover ? <img className="cover-preview" src={variantUrl(doc.cover.src, '235:100', 600)} alt="" /> : <p className="hint">尚未设置</p>}
        <button onClick={() => setDesigning(true)}><span className="ui-legacy-icon" aria-hidden="true">🎨 </span><UiIcon name="cover" /> 设计封面</button>
      </div>
      <Help title="编辑模块">提示：点击画布中的模块即可编辑该模块；双击正文类模块可直接编辑文字。</Help>
      {designing && <CoverDesigner onClose={() => setDesigning(false)} />}
    </div>
  )
}

/** Saving a theme may outlive this panel or the document it was requested for. */
function useThemeSave() {
  const active = useRef(true)
  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const save = async (theme: Theme) => {
    if (pending.current) return
    pending.current = true
    setSaving(true)
    const expected = useStore.getState().doc
    const { commit, notify, refreshThemes } = useStore.getState()
    try {
      await api.saveTheme(theme)
      registerTheme(theme)
      refreshThemes()
      if (!active.current) return
      if (useStore.getState().doc !== expected) {
        notify('主题已保存，但文稿已变化，未应用到当前文稿。可从主题列表手动选择。', 'error')
        return
      }
      commit({ ...expected, themeId: theme.id, themeOverrides: undefined })
      notify(`主题已保存并应用「${theme.name}」`)
    } catch (error) {
      if (active.current) notify(error instanceof Error ? error.message : '主题保存失败，请重试', 'error')
    } finally {
      pending.current = false
      if (active.current) setSaving(false)
    }
  }
  return { save, saving }
}

function ThemePanel() {
  const doc = useStore((s) => s.doc)
  const themes = useStore((s) => s.themes)
  const { commit } = useStore.getState()
  const { save, saving } = useThemeSave()
  const theme = resolveTheme(doc)
  const setOverride = (patch: Partial<ThemeTokens>, key: string) => {
    const o = doc.themeOverrides ?? {}
    commit({ ...doc, themeOverrides: { ...o, ...patch, colors: { ...(o.colors ?? {}), ...(patch.colors ?? {}) } as any } }, `theme:${key}`)
  }
  const num = (label: string, key: keyof ThemeTokens, min: number, max: number, step = 1) => (
    <label className="field slider">
      <span>{label}<b>{String(theme[key])}</b></span>
      <input type="range" min={min} max={max} step={step} value={theme[key] as number} onChange={(e) => setOverride({ [key]: Number(e.target.value) } as any, key)} />
    </label>
  )
  const color = (label: string, key: keyof Theme['colors']) => (
    <label className="color-field">
      <input type="color" value={theme.colors[key]} onChange={(e) => setOverride({ colors: { [key]: e.target.value } as any }, `c-${key}`)} />
      <span>{label}</span>
    </label>
  )
  return (
    <div className="props-form">
      <h4>视觉主题 · 一键切换全文</h4>
      <div className="theme-grid">
        {themes.map((t) => (
          <button key={t.id} className={`theme-card ${doc.themeId === t.id ? 'on' : ''}`} onClick={() => commit({ ...doc, themeId: t.id, themeOverrides: undefined })} title={t.description} data-testid={`theme-${t.id}`}>
            <span className="swatch">
              {[t.colors.primary, t.colors.accent, t.colors.primarySoft].map((c) => <i key={c} style={{ background: c }} />)}
            </span>
            <b>{t.name}</b>
          </button>
        ))}
      </div>
      <button
        className="wide"
        title="把封面、标题、卡片、引言、分割的样式都改为“跟随主题”，切换主题时整体变化"
        onClick={() => commit({ ...doc, blocks: doc.blocks.map((b) => ('variant' in b.props && ['cover', 'heading', 'card', 'quote', 'divider'].includes(b.type) ? ({ ...b, props: { ...b.props, variant: 'auto' } } as typeof b) : b)) })}
      >
        全部模块样式跟随主题
      </button>
      <ArticleLook />
      <h4>微调{doc.themeOverrides && <button className="link" onClick={() => commit({ ...doc, themeOverrides: undefined })}>重置</button>}</h4>
      <div className="color-row">{color('主色', 'primary')}{color('强调', 'accent')}{color('浅底', 'primarySoft')}{color('正文', 'text')}{color('辅助', 'muted')}</div>
      {num('正文字号', 'fontSize', 13, 18)}
      {num('大标题字号', 'h1Size', 18, 32)}
      {num('小标题字号', 'h2Size', 15, 24)}
      {num('行距', 'lineHeight', 1.4, 2.4, 0.05)}
      {num('字间距', 'letterSpacing', 0, 2, 0.1)}
      {num('段落间距', 'paragraphSpacing', 6, 32)}
      {num('模块间距', 'blockSpacing', 12, 48)}
      {num('圆角', 'radius', 0, 20)}
      {num('图片圆角', 'imageRadius', 0, 20)}
      <button
        className="wide"
        disabled={saving}
        onClick={async () => {
          const name = prompt('保存为我的主题，名称：', `${getTheme(doc.themeId).name} · 自定义`)
          if (!name) return
          const t: Theme = { ...theme, id: `custom-${Date.now().toString(36)}`, name, description: '用户自定义主题' }
          await save(t)
        }}
      >
        保存为我的主题
      </button>
    </div>
  )
}

/** 文章字体与页面底色：写进主题覆盖项，画布、预览和导出的公众号 HTML 都会带上 */
function ArticleLook() {
  const doc = useStore((s) => s.doc)
  const { commit } = useStore.getState()
  const theme = resolveTheme(doc)
  const base = getTheme(doc.themeId)
  const fontId = (stack: string) => ARTICLE_FONTS.find((f) => f.stack === stack)?.id ?? ''
  const setFont = (key: 'fontBody' | 'fontHeading', id: string) => {
    const f = ARTICLE_FONTS.find((x) => x.id === id)
    if (f) commit({ ...doc, themeOverrides: { ...doc.themeOverrides, [key]: f.stack } }, `theme:${key}`)
  }
  // 铺底色时卡片改成白底才能和页面区分；换回纯白时恢复主题原来的卡片色
  const setBg = (color: string) => {
    const colors = { ...(doc.themeOverrides?.colors ?? {}) }
    delete colors.bg
    delete colors.surface
    if (color.toUpperCase() !== base.colors.bg.toUpperCase()) Object.assign(colors, { bg: color }, hasPageBackground(color) && { surface: '#FFFFFF' })
    const { colors: _old, ...rest } = doc.themeOverrides ?? {}
    const next = Object.keys(colors).length ? { ...rest, colors: colors as Theme['colors'] } : rest
    commit({ ...doc, themeOverrides: Object.keys(next).length ? next : undefined }, 'theme:page-bg')
  }
  const bg = theme.colors.bg.toUpperCase()
  return (
    <>
      <h4>字体与背景</h4>
      <div className="font-row">
        {(['fontBody', 'fontHeading'] as const).map((key) => (
          <label className="field" key={key}>
            <span>{key === 'fontBody' ? '正文字体' : '标题字体'}</span>
            <select value={fontId(theme[key])} onChange={(e) => setFont(key, e.target.value)} style={{ fontFamily: theme[key] }} data-testid={`article-${key}`}>
              {!fontId(theme[key]) && <option value="">主题自带</option>}
              {ARTICLE_FONTS.map((f) => <option key={f.id} value={f.id} style={{ fontFamily: f.stack }}>{f.name}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="field" role="group" aria-label="页面背景">
        <span>页面背景<b className="bg-name">{PAGE_BACKGROUNDS.find((p) => p.color === bg)?.name ?? '自定义'}</b></span>
        <div className="bg-swatches">
          {PAGE_BACKGROUNDS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`bg-swatch${bg === p.color ? ' on' : ''}`}
              style={{ background: p.color }}
              title={p.name}
              aria-label={p.name}
              aria-pressed={bg === p.color}
              data-testid={`page-bg-${p.id}`}
              onClick={() => setBg(p.color)}
            />
          ))}
          <label className="bg-swatch custom" title="自定义颜色">
            <input type="color" value={theme.colors.bg} onChange={(e) => setBg(e.target.value)} aria-label="自定义背景色" />
          </label>
        </div>
      </div>
      <p className="hint">公众号不能加载网络字体：读者手机上没有楷体、仿宋、圆体时会显示为系统默认字体。铺底色后正文四周会自动留白，卡片改为白底。</p>
    </>
  )
}

function AiPanel() {
  const selected = useStore(selectedBlock)
  const selectedIds = useStore(s => s.selectedIds)
  const doc = useStore((s) => s.doc)
  const proposal = useStore((s) => s.proposal)
  const { epoch, owns } = useSelectionLifetime()
  const { scope, setScope } = useSelectionScope(doc.id, selectedIds, epoch)
  const { propose, notify } = useStore.getState()
  const [ai, setAi] = useState<AiStatus | null>(null)
  const [instruction, setInstruction] = useState('')
  const [collectImages, setCollectImages] = useState(false)
  const collectionOpen = useRef(false)
  const suggestionController = useRef<AbortController | null>(null)
  const openCollection = () => {
    collectionOpen.current = true
    suggestionController.current?.abort()
    setCollectImages(true)
  }
  const closeCollection = () => {
    collectionOpen.current = false
    setCollectImages(false)
  }
  const imageCommand = isImageLibraryRequest(instruction)
  const [busy, setBusy] = useState(false)
  const [autoSuggest, setAutoSuggest] = useState(readSuggestionPreference)
  const [suggestion, setSuggestion] = useState({ key: '', text: '', error: '' })
  const selectedId = scope === 'selection' && selectedIds.length ? selectedIds.length === 1 ? selectedIds[0] : selectedIds : undefined
  // Strip image URLs and rich-text metadata, and send only selected content in selection mode.
  const context = useMemo(() => aiContext(doc, selectedId), [doc, selectedId])
  const contextKey = JSON.stringify([doc.id, context, selectedId, ai?.profileId, ai?.model, ai?.provider, instructionSuggestions.revision])
  useEffect(() => {
    if (collectImages || !autoSuggest || !ai?.enabled || instruction || busy || !context.blocks.length) return
    const controller = new AbortController()
    suggestionController.current = controller
    const active = () => !collectionOpen.current && owns(epoch) && !controller.signal.aborted
    const timer = setTimeout(() => {
      if (!active()) return
      instructionSuggestions.get(contextKey, () => {
        if (!active()) { controller.abort(); return Promise.resolve({ suggestion: '' }) }
        return api.aiSuggestInstruction(context, ai.profileId, selectedId, controller.signal)
      }, controller.signal)
        .then((text) => { if (active()) setSuggestion({ key: contextKey, text, error: '' }) })
        .catch(() => { if (active()) setSuggestion({ key: contextKey, text: '', error: '自动建议暂不可用，可以直接输入修改要求。' }) })
    }, 1500)
    return () => {
      clearTimeout(timer)
      controller.abort()
      if (suggestionController.current === controller) suggestionController.current = null
    }
  }, [collectImages, autoSuggest, ai, instruction, busy, context, contextKey, selectedId, epoch, owns])
  useEffect(() => {
    const load = () => api.aiStatus().then(setAi).catch(() => setAi(null))
    void load()
    window.addEventListener('ai-settings-changed', load)
    return () => window.removeEventListener('ai-settings-changed', load)
  }, [])
  const request = useRef(0)
  const requesting = useRef(false)
  useEffect(() => () => { request.current++; requesting.current = false }, [])
  // A pending response belongs to the selection/scope at submission, not the next one.
  useEffect(() => {
    request.current++
    if (requesting.current) {
      requesting.current = false
      setBusy(false)
      notify('选择范围已变化，旧请求结果将被忽略，请重新生成建议。', 'error')
    }
  }, [doc.id, epoch, scope, notify])
  const run = async () => {
    if (!instruction.trim() || requesting.current || !owns(epoch)) return
    if (imageCommand) { openCollection(); return }
    requesting.current = true
    const generation = ++request.current
    setBusy(true)
    try {
      const r = await api.aiEdit(aiContext(doc, selectedId), instruction, undefined, selectedId)
      if (generation !== request.current || !owns(epoch)) return
      if (useStore.getState().doc !== doc) throw new Error('文档已在请求期间发生变化，请重新生成修改建议')
      propose(r.summary ?? 'AI 修改建议', Array.isArray(r.ops) ? r.ops : [], selectedId, r)
    } catch (e: any) {
      if (generation === request.current && owns(epoch)) notify(e.message, 'error')
    } finally {
      if (generation === request.current && owns(epoch)) { requesting.current = false; setBusy(false) }
    }
  }
  return (
    <div className="props-form">
      <h4>AI 设计助手</h4>
      <p className={`ai-status ${ai?.enabled ? 'on' : ''}`}>
        {ai?.enabled ? `当前模型：${ai.name} / ${ai.model}` : '尚未配置 AI 模型。以下规则动作可离线使用。'}{' '}
        <button className="link" onClick={() => window.dispatchEvent(new Event('open-ai-settings'))}>{ai?.enabled ? '切换' : '去配置'}</button>
      </p>
      <label className="field"><span>修改范围</span>
        <select data-testid="ai-edit-scope" value={scope} onChange={(e) => setScope(e.target.value as 'selection' | 'document')} disabled={busy}>
          {selectedIds.length > 0 && <option value="selection">{selectedIds.length > 1 ? `已选 ${selectedIds.length} 个模块` : `仅选中模块：${selected ? summarize(selected).trim().slice(0, 56) || blockLabel(selected) : ''}`}</option>}
          <option value="document">全文</option>
        </select>
      </label>
      <p className="hint">{selected && scope === 'selection' ? `仅生成已选 ${selectedIds.length} 个模块的修改建议，其他模块不会被修改。` : '当前范围为全文；在画布点选一个模块后，可切换为仅修改选中模块。'}</p>
      <label className="hint"><input type="checkbox" checked={autoSuggest} onChange={(e) => { saveSuggestionPreference(e.target.checked); setAutoSuggest(e.target.checked) }} /> 自动生成输入建议</label>
      <p className="hint">开启后会将当前范围的文稿发送到当前模型，可能产生 API 费用；当前页面的建议请求间隔至少 30 秒。不发送图片文件。</p>
      <SuggestionInput value={instruction} onChange={setInstruction} disabled={busy} suggestion={autoSuggest && suggestion.key === contextKey ? suggestion.text : ''} />
      {autoSuggest && suggestion.key === contextKey && suggestion.error && <p className="hint" role="status">{suggestion.error}</p>}
      <button className="primary wide" data-testid={imageCommand ? 'ai-image-library-command' : undefined} disabled={(!ai?.enabled && !imageCommand) || busy} onClick={run}>{imageCommand ? '收集图片到素材库' : busy ? 'AI 思考中…' : '生成修改建议'}</button>
      <button disabled={busy} onClick={openCollection} data-testid="collect-article-images">收集当前范围图片到素材库</button>
      {collectImages && <ArticleImageImport doc={doc} selectedId={selectedId} onClose={closeCollection} />}
      <h4>规则动作</h4>
      <div className="quick-grid">
        {QUICK_ACTIONS.map((a) => (
          <button key={a.id} onClick={() => { const r = a.run(doc); propose(r.summary, r.ops) }} data-testid={`qa-${a.id}`}>{a.label}</button>
        ))}
      </div>
      {proposal && <button className="wide" onClick={() => window.dispatchEvent(new CustomEvent('workspace-view', { detail: 'canvas' }))}>在文中审阅修改（{proposal.items.filter(i => i.status === 'pending').length}）</button>}
    </div>
  )
}

function ReferencePanel() {
  const [html, setHtml] = useState('')
  const [url, setUrl] = useState('')
  const [report, setReport] = useState<StyleReport | null>(null)
  const [authorized, setAuthorized] = useState(false)
  const { notify } = useStore.getState()
  const { save, saving } = useThemeSave()
  const draft = useMemo(() => (report ? themeFromReport(report, '参考风格主题') : null), [report])
  const analyze = (source: string) => {
    const dom = new DOMParser().parseFromString(source, 'text/html')
    const r = analyzeStyle(dom.body)
    if (r.sampleCount < 3) return notify('样式样本太少：请粘贴带内联样式的公众号文章 HTML', 'error')
    setReport(r)
  }
  return (
    <div className="props-form">
      <h4><Help title="参考风格学习">只提取字号层级、颜色、行距、间距、圆角与装饰倾向等数值参数，生成全新的原创主题；不复制原文结构、文字或素材。</Help></h4>
      <label className="check">
        <input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} />
        我确认对参考文章拥有使用权或已获授权
      </label>
      <label className="field"><span>公众号文章链接</span><input value={url} placeholder="https://mp.weixin.qq.com/s/..." onChange={(e) => setUrl(e.target.value)} /></label>
      <button
        disabled={!authorized || !url}
        onClick={async () => {
          try {
            analyze((await api.fetchReference(url)).html)
          } catch (e: any) {
            notify(e.message, 'error')
          }
        }}
      >
        抓取并分析
      </button>
      <label className="field"><span><Help title="或粘贴文章 HTML">在浏览器中复制正文后，用开发者工具复制 #js_content 元素。</Help></span><textarea aria-label="或粘贴文章 HTML" rows={4} value={html} onChange={(e) => setHtml(e.target.value)} /></label>
      <button disabled={!authorized || !html} onClick={() => analyze(html)}>分析粘贴内容</button>
      {report && draft && (
        <div className="report">
          <h4>提取结果（{report.sampleCount} 个样式样本）</h4>
          <div className="color-row">
            {report.colors.slice(0, 6).map((c) => <i key={c.color} className="dot" style={{ background: c.color }} title={`${c.color} ×${c.count}`} />)}
          </div>
          <p>字号：{report.fontSizes.map((f) => `${f.size}px`).join(' / ')}</p>
          <p>行距 {report.lineHeight} · 字距 {report.letterSpacing}px · 段距 {report.paragraphSpacing}px · 圆角 {report.radius}px</p>
          <p>装饰倾向：竖线 {report.traits.borderLeft} · 胶囊 {report.traits.pill} · 居中 {report.traits.centered} · 图片 {report.traits.images}</p>
          <h4>生成的主题</h4>
          <div className="color-row">
            {Object.entries(draft.colors).map(([k, c]) => <i key={k} className="dot" style={{ background: c }} title={`${k} ${c}`} />)}
          </div>
          <p>标题样式 {draft.headingVariant} · 引言 {draft.quoteVariant} · 卡片 {draft.cardVariant}</p>
          <button
            className="primary wide"
            disabled={saving}
            onClick={async () => {
              const name = prompt('新主题名称', '我的参考风格')
              if (!name) return
              const t = { ...draft, name }
              await save(t)
            }}
          >
            保存并应用为新主题
          </button>
        </div>
      )}
    </div>
  )
}

function SelectedModuleProperties({ block }: { block: Block }) {
  const [expanded, setExpanded] = useState(true)
  const excerpt = summarize(block).replace(/\s+/g, ' ').trim()
  return (
    <details
      className="selected-module-properties"
      data-testid="selected-module-properties"
      data-module-id={block.id}
      open={expanded}
      onToggle={event => setExpanded(event.currentTarget.open)}
    >
      <summary>{blockLabel(block)}{excerpt && <> · {excerpt.slice(0, 80)}{excerpt.length > 80 && '…'}</>}</summary>
      <PropsForm block={block} />
    </details>
  )
}

function MultiSelectionProperties({ blocks, ids }: { blocks: Doc['blocks']; ids: string[] }) {
  const selected = useMemo(() => {
    const membership = new Set(ids)
    return flatBlocks(blocks).filter(item => membership.has(item.id))
  }, [blocks, ids])
  return (
    <div className="props-form" data-testid="multi-selection-properties">
      <h4>已选 {selected.length} 个模块</h4>
      <Help title="多选属性">展开后可分别编辑模块的属性。左侧素材仍用于当前主选模块。</Help>
      {selected.map(item => <SelectedModuleProperties key={item.id} block={item} />)}
      <button className="danger" data-testid="delete-selected-blocks" onClick={() => useStore.getState().removeSelected()}>删除所选模块</button>
      <button onClick={() => useStore.getState().select(null)}>取消选择</button>
    </div>
  )
}

export function RightPanel() {
  const [tab, setTab] = useState<Tab>('style')
  const block = useStore(selectedBlock)
  const selectedIds = useStore(s=>s.selectedIds)
  const doc = useStore(s=>s.doc)
  const hasProposal = useStore((s) => !!s.proposal)
  useEffect(() => {
    if (hasProposal) setTab('ai')
  }, [hasProposal])
  return (
    <aside className="panel right">
      <nav className="tabs">
        {(['style', 'theme', 'ai', 'reference'] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)} data-testid={`tab-${t}`}>
            {{ style: block ? '模块' : '文章', theme: '主题', ai: 'AI 设计', reference: '参考风格' }[t]}
          </button>
        ))}
      </nav>
      <div className="panel-body">
        {tab === 'style' && (selectedIds.length > 1
          ? <MultiSelectionProperties key={doc.id} blocks={doc.blocks} ids={selectedIds} />
          : block ? <PropsForm key={block.id} block={block} /> : <DocSettings />)}
        {tab === 'theme' && <ThemePanel />}
        {tab === 'ai' && <AiPanel />}
        {tab === 'reference' && <ReferencePanel />}
      </div>
    </aside>
  )
}
