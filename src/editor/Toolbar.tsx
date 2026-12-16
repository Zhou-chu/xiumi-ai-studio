import { ColorModeControl } from './ColorModeControl'
import { Help } from './Help'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { compileDoc, variantUrl } from '../core/compiler'
import { docToMarkdown } from '../core/exporters'
import { displayHtml } from '../core/images'
import { slimHtml } from '../core/slim'
import { DataModal } from './DataModal'
import { DRAFT_LIMIT, draftLength, DraftLengthPanel } from './DraftLength'
import { checkedXiumiParts, splitForXiumi, xiumiReport, xiumiSvgBoxes } from '../core/xiumiExport'
import { AiSettingsModal } from './AiSettingsModal'
import { api, type AppInfo, type Asset, type VersionSummary } from './api'
import { Modal } from './Modal'
import { flushSave, normalizeDoc, saveConflictCopy, saveNow, useStore } from './store'
import { assertReplayCanPublish, compileForWechat, copyRichText, download, hasReplay, REPLAY_LOCAL_ONLY, standaloneHtml, xiumiPackage, xiumiUploaded, type ImageMode } from './wechatOutput'

const ArticleImportModal = lazy(() => import('./ArticleImport').then((m) => ({ default: m.ArticleImportModal })))
const ProjectBackupModal = lazy(() => import('./ProjectBackupModal'))
const ImportWizard = lazy(() => import('./ImportWizard').then((m) => ({ default: m.ImportWizard })))

export function PhonePreview({ html, title, onClose }: { html: string; title: string; onClose: () => void }) {
  const doc = useStore((s) => s.doc)
  return (
    <Modal title={title} onClose={onClose} width={460}>
      <div className="phone-preview">
        <iframe title="手机预览" srcDoc={standaloneHtml(doc, displayHtml(html))} data-testid="preview-frame" />
      </div>
      <Help title="文章预览">375px 宽度模拟公众号文章页。</Help>
    </Modal>
  )
}

export function VersionsModal({ onClose }: { onClose: () => void }) {
  const doc = useStore((s) => s.doc)
  const { commit, notify } = useStore.getState()
  const active = useRef(true)
  const listRequest = useRef(0)
  const restoreRequest = useRef(0)
  const contextVersion = useRef(0)
  const pendingSave = useRef(false)
  const [saving, setSaving] = useState(false)
  const [loaded, setLoaded] = useState<{ docId: string; items: VersionSummary[]; failed: boolean } | null>(null)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  useEffect(() => useStore.subscribe((next, previous) => {
    if (next.doc !== previous.doc) ++contextVersion.current
  }), [])

  const refresh = useCallback(async (id: string) => {
    const generation = ++listRequest.current
    const stillCurrent = () => active.current && generation === listRequest.current && useStore.getState().doc.id === id
    try {
      const items = await api.versions(id)
      if (stillCurrent()) setLoaded({ docId: id, items, failed: false })
    } catch {
      if (!stillCurrent()) return
      setLoaded((prior) => ({ docId: id, items: prior?.docId === id ? prior.items : [], failed: true }))
      notify('加载版本列表失败，请重试。', 'error')
    }
  }, [notify])
  useEffect(() => { void refresh(doc.id) }, [doc.id, refresh])

  const close = () => {
    active.current = false
    onClose()
  }
  const ownsContext = (expected: typeof doc, generation: number) =>
    active.current && generation === contextVersion.current && useStore.getState().doc === expected
  const saveVersion = async () => {
    if (pendingSave.current || !active.current || useStore.getState().doc !== doc) return
    const generation = contextVersion.current
    pendingSave.current = true
    try {
      const label = prompt('版本说明', `手动保存 ${new Date().toLocaleTimeString()}`)
      if (label === null || !ownsContext(doc, generation)) return
      setSaving(true)
      await api.saveVersion(doc, label || '手动保存')
      if (!ownsContext(doc, generation)) return
      notify('版本已保存')
      void refresh(doc.id)
    } catch {
      if (ownsContext(doc, generation)) notify('版本保存失败，当前文稿未改变，请重试。', 'error')
    } finally {
      pendingSave.current = false
      if (active.current) setSaving(false)
    }
  }
  const restoreVersion = async (version: VersionSummary) => {
    if (!active.current || useStore.getState().doc !== doc) return
    const generation = ++restoreRequest.current
    const versionContext = contextVersion.current
    try {
      const { doc: old } = await api.version(doc.id, version.id)
      if (!active.current || generation !== restoreRequest.current) return
      if (!ownsContext(doc, versionContext)) {
        if (useStore.getState().doc.id === doc.id) {
          notify('等待期间文稿已变化，已保留当前内容。请重新选择恢复版本。', 'error')
        }
        return
      }
      commit(normalizeDoc({ ...old, id: doc.id }))
      notify(`已恢复「${version.label}」`)
      close()
    } catch {
      if (generation === restoreRequest.current && ownsContext(doc, versionContext)) {
        notify('版本恢复失败，当前文稿未改变，请重试。', 'error')
      }
    }
  }
  const currentList = loaded?.docId === doc.id ? loaded : null
  return (
    <Modal title="历史版本" onClose={close}>
      <button className="primary wide" disabled={saving} onClick={saveVersion}>
        保存当前为新版本
      </button>
      <Help title="历史版本">恢复版本后可用 Ctrl+Z 撤回恢复操作；每个项目保留最近 50 个版本。</Help>
      {currentList?.items.map((v) => (
        <div key={v.id} className="list-row">
          <div className="grow">
            <b>{v.label}</b>
            <small>{new Date(v.createdAt).toLocaleString()} · {v.blockCount} 个模块</small>
          </div>
          <button onClick={() => { void restoreVersion(v) }}>恢复</button>
        </div>
      ))}
      {!currentList && <p className="empty">正在加载版本列表…</p>}
      {currentList?.failed && (
        <p className="empty">
          <span role="alert">暂时无法加载版本列表。</span>{' '}
          <button type="button" onClick={() => { void refresh(doc.id) }}>重试</button>
        </p>
      )}
      {currentList && !currentList.failed && !currentList.items.length && <p className="empty">还没有保存过版本</p>}
    </Modal>
  )
}

function ExportModal({ onClose }: { onClose: () => void }) {
  const doc = useStore((s) => s.doc)
  const notify = useStore((s) => s.notify)
  const [wx, setWx] = useState<{ configured: boolean } | null>(null)
  const [mode, setMode] = useState<ImageMode>('embed')
  const [busy, setBusy] = useState('')
  const [report, setReport] = useState<{ charCount: number; warnings: string[] } | null>(null)
  const [draftOpen, setDraftOpen] = useState(false)
  /** 压缩 HTML（看起来不变）：超出草稿箱上限时默认打开 */
  const [slim, setSlim] = useState(() => draftLength(doc).raw >= DRAFT_LIMIT)
  useEffect(() => {
    api.wechatStatus().then(setWx).catch(() => setWx({ configured: false }))
  }, [])
  const base = compileDoc(doc)
  const safeName = (doc.title || 'article').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)
  const replayOnly = hasReplay(doc)
  const xiumi = replayOnly ? null : xiumiReport(base.html)
  const xiumiParts = replayOnly ? 0 : splitForXiumi(xiumiSvgBoxes(base.html)).length
  /** 超出秀米一次导入的上限时先提示会导出多份文件；用户取消就不下载 */
  const confirmParts = (parts: number) =>
    parts <= 1 || confirm(`这篇超出秀米一次导入的上限（约 13 万字符，超出部分会被秀米丢掉），将导出 ${parts} 份文件（打包为 zip）。\n\n请下载后解压，按「导入秀米-1.txt」到「导入秀米-${parts}.txt」的顺序依次导入秀米。\n\n点“确定”继续导出（上传模式会先上传图片）。`)
  const runXiumi = async (fn: () => Promise<void>) => {
    try {
      await fn()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const copy = async () => {
    setBusy('准备中…')
    try {
      assertReplayCanPublish(doc)
      const compiled = compileForWechat(doc, mode, setBusy).then((result) => {
        const html = slim ? slimHtml(result.html).html : result.html
        setReport({ ...result, charCount: html.length })
        return html
      })
      const how = await copyRichText(compiled)
      notify(`已复制（${how === 'clipboard-api' ? '富文本' : '兼容模式'}），到公众号后台编辑器中 Ctrl+V 粘贴`)
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setBusy('')
    }
  }

  return (
    <Modal title="导出与发布" onClose={onClose} width={620}>
      {replayOnly && <p className="warn" role="status">{REPLAY_LOCAL_ONLY}</p>}
      <DraftLengthPanel doc={doc} slim={slim} setSlim={setSlim} />
      <section className="export-section">
        <h4>复制到公众号后台</h4>
        {!replayOnly && <><div className="seg">
          <button className={mode === 'embed' ? 'on' : ''} onClick={() => setMode('embed')}>内嵌图片</button>
          <button className={mode === 'wechat' ? 'on' : ''} disabled={!wx?.configured} onClick={() => setMode('wechat')} title={wx?.configured ? '' : '需在 .env 配置公众号 AppID/AppSecret'}>上传到微信图床</button>
          <button className={mode === 'absolute' ? 'on' : ''} onClick={() => setMode('absolute')}>原图链接</button>
        </div>
        <p className="hint">
          {mode === 'embed' && '图片以 base64 内嵌在剪贴板中，无需公网图床。是否被公众号后台自动转存尚未在真实后台验证，粘贴后请检查图片。'}
          {mode === 'wechat' && '先调用 media/uploadimg 把图片上传到微信，正文使用 mmbiz 域名图片，最稳妥。'}
          {mode === 'absolute' && '使用本机地址，仅适合部署到公网服务器后使用；localhost 地址在微信中无法显示。'}
        </p></>}
        <button className="primary wide" disabled={!!busy || replayOnly} onClick={copy} data-testid="copy-wechat">{busy || '复制到剪贴板'}</button>
        {report && (
          <div className="report">
            <p>HTML 长度 {report.charCount.toLocaleString()} 字符</p>
            {report.warnings.length ? report.warnings.map((w) => <p key={w} className="warn">⚠ {w}</p>) : <p className="ok">✓ 通过静态兼容检查（不等于真机验证）</p>}
          </div>
        )}
      </section>

      <section className="export-section">
        <h4>推送到草稿箱</h4>
        {!replayOnly && <p className="hint">{wx?.configured ? '已配置公众号接口。推送前会再次确认，只会创建草稿，不会群发。' : '未配置：在项目根目录 .env 中填写 WECHAT_APPID / WECHAT_APPSECRET 并在公众号后台添加 IP 白名单后重启服务。'}</p>}
        <button className="wide" disabled={replayOnly || !wx?.configured} onClick={() => setDraftOpen(true)}>推送到草稿箱…</button>
      </section>

      <section className="export-section" data-testid="xiumi-section">
        <h4>导入秀米</h4>
        {xiumi && <p className="hint">秀米不接受内嵌图片，但能显示微信图床的图片。{xiumi.localImages ? `这篇有 ${xiumi.localImages} 张本地图片需要处理。` : '这篇没有本地图片，可以直接导入。'}</p>}
        {xiumi && xiumi.backgrounds > 0 && <p className="hint">有 {xiumi.backgrounds} 处背景图（如轮播）：导入后能显示，但在秀米里不能单独选中编辑。</p>}
        {xiumiParts > 1 && <p className="warn" data-testid="xiumi-parts">⚠ 这篇超出秀米一次导入的上限（约 13 万字符，超出部分会被秀米丢掉），将导出 {xiumiParts} 份文件，请下载后依次导入秀米。</p>}
        {xiumi && xiumi.dataImages > 0 && <p className="warn">⚠ 有 {xiumi.dataImages} 处导入时自带的内嵌图片，秀米会换成占位图。</p>}
        {xiumi && xiumi.localBackgrounds > 0 && !wx?.configured && <p className="warn">⚠ 有 {xiumi.localBackgrounds} 处背景图用了本地素材。不配置微信接口的话，它们在秀米里无法替换。</p>}
        <div className="row gap">
          {xiumi && xiumi.localImages > 0 && (
            <button
              className="primary"
              disabled={!!busy || !wx?.configured}
              title={wx?.configured ? '' : '需在 .env 配置公众号 AppID/AppSecret'}
              data-testid="xiumi-upload"
              onClick={() =>
                runXiumi(async () => {
                  if (!confirmParts(checkedXiumiParts(base.html).length)) return
                  setBusy('上传图片…')
                  const r = await xiumiUploaded(doc, setBusy)
                  download(`${safeName}-${r.name}`, r.blob)
                  notify(r.parts > 1 ? `已下载，解压后按「说明.txt」依次导入 ${r.parts} 个文件` : '已下载，在秀米“导入 HTML 代码”里使用')
                })
              }
            >
              上传图片到微信并下载
            </button>
          )}
          <button
            disabled={!!busy}
            data-testid="xiumi-package"
            onClick={() =>
              runXiumi(async () => {
                setBusy('打包…')
                const r = await xiumiPackage(doc, setBusy)
                if (!confirmParts(r.parts)) return
                download(`${safeName}-${r.name}`, r.blob)
                notify(r.parts > 1 || r.images ? `已下载，解压后按「说明.txt」操作${r.parts > 1 ? `，依次导入 ${r.parts} 个文件` : ''}${r.images ? `，导入后需手动替换 ${r.images} 张图片` : ''}` : '已下载，在秀米“导入 HTML 代码”里使用')
              })
            }
          >
            {replayOnly ? '下载秀米导入文件（不上传）' : xiumi?.localImages ? '下载 HTML 和图片包（手动替换）' : '下载 HTML'}
          </button>
        </div>
        {!replayOnly && <p className="hint">
          {wx?.configured ? '“上传”会把本地图片发送到微信服务器，只存图片，不创建草稿，也不群发。' : '未配置微信接口时，只能导入后在秀米里手动替换图片。配置方法见上方“推送到草稿箱”。'}
        </p>}
      </section>

      <section className="export-section">
        <h4>下载文件</h4>
        <p className="hint">当前 HTML 长度 {base.charCount.toLocaleString()} 字符{!replayOnly && base.charCount >= 20000 ? '（超过草稿箱接口 2 万字符上限，可用复制方式发布）' : ''}。{replayOnly ? '在桌面浏览器打开本地文件查看回放。' : '“图片内嵌”的文件不适合导入秀米。'}</p>
        <div className="row gap">
          <button onClick={() => download(`${safeName}.md`, docToMarkdown({ ...doc, blocks: doc.blocks }).replace(/\]\(\/media\//g, `](${location.origin}/media/`), 'text/markdown')}>Markdown</button>
          <button onClick={() => download(`${safeName}.json`, JSON.stringify(doc, null, 2), 'application/json')}>编辑器 JSON</button>
          <button
            onClick={async () => {
              setBusy('生成 HTML…')
              try {
                const r = await compileForWechat(doc, 'embed', setBusy)
                download(`${safeName}.html`, standaloneHtml(doc, r.html), 'text/html')
              } finally {
                setBusy('')
              }
            }}
          >
            {replayOnly ? '本地 HTML（保留回放）' : '微信 HTML（图片内嵌）'}
          </button>
        </div>
      </section>
      {draftOpen && <DraftModal slim={slim} onClose={() => setDraftOpen(false)} />}
    </Modal>
  )
}

function DraftModal({ onClose, slim }: { onClose: () => void; slim: boolean }) {
  const doc = useStore((s) => s.doc)
  const notify = useStore((s) => s.notify)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState('')
  const cover = doc.cover?.src
  const issues = [!doc.title.trim() && '缺少标题', !cover && '缺少封面（在「文章」面板设计或设置封面）', doc.digest.length > 120 && '摘要超过 120 字'].filter(Boolean) as string[]
  const push = async () => {
    try {
      setBusy('上传图片…')
      assertReplayCanPublish(doc)
      const r = await compileForWechat(doc, 'wechat', setBusy)
      const html = slim ? slimHtml(r.html).html : r.html
      if (html.length >= DRAFT_LIMIT) throw new Error(`正文 HTML ${html.length} 字符${slim ? '（已压缩）' : ''}，超过接口 20,000 字符上限。可以在「导出与发布」里${slim ? '' : '勾选压缩 HTML、'}拆成几篇，或使用“复制到公众号后台”。`)
      setBusy('创建草稿…')
      const res = await api.wechatDraft({ title: doc.title, author: doc.author, digest: doc.digest, html, cover: cover!, confirm: true })
      setResult(`草稿已创建，media_id：${res.media_id}。请到公众号后台「草稿箱」中检查后再手动发布。`)
      notify('已推送到草稿箱')
    } catch (e: any) {
      notify(e.message, 'error')
      setResult(`失败：${e.message}`)
    } finally {
      setBusy('')
    }
  }
  return (
    <Modal title="确认推送到公众号草稿箱" onClose={onClose}>
      <dl className="kv">
        <dt>标题</dt><dd>{doc.title}</dd>
        <dt>作者</dt><dd>{doc.author || '（空）'}</dd>
        <dt>摘要</dt><dd>{doc.digest || '（空，微信将自动截取正文）'}</dd>
        <dt>封面</dt><dd>{cover ? <img className="cover-preview" src={variantUrl(cover, '235:100', 600)} alt="" /> : '未设置'}</dd>
      </dl>
      {issues.map((i) => <p key={i} className="warn">⚠ {i}</p>)}
      <label className="check">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        我确认将以上内容和图片上传到我的公众号，并创建一篇草稿（不会群发）
      </label>
      {result && <p className="report">{result}</p>}
      <div className="modal-actions">
        <button onClick={onClose}>取消</button>
        <button className="primary" disabled={!confirmed || issues.length > 0 || !!busy} onClick={push}>{busy || '确认推送'}</button>
      </div>
    </Modal>
  )
}

export function Toolbar() {
  const doc = useStore((s) => s.doc)
  const saveStatus = useStore((s) => s.saveStatus)
  const saveError = useStore((s) => s.saveError)
  const saveConflict = useStore((s) => s.saveConflict)
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const { undo, redo, setDocFields } = useStore.getState()
  const [modal, setModal] = useState<'' | 'preview' | 'versions' | 'export' | 'import' | 'ai' | 'article' | 'project-backup' | 'data'>('')
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  const [quitStatus, setQuitStatus] = useState<'' | 'pending' | 'accepted'>('')
  const quitPending = useRef(false)
  useEffect(() => {
    let active = true
    void api.appInfo().then(info => { if (active) setAppInfo(info) }, () => {})
    return () => { active = false }
  }, [])
  const quitDesktop = async () => {
    if (!appInfo?.canQuit || quitPending.current) return
    quitPending.current = true
    setQuitStatus('pending')
    try {
      await flushSave()
      const result = await api.quit()
      if (!result.ok) throw new Error('程序未确认退出')
      setQuitStatus('accepted')
      useStore.getState().notify('已请求退出桌面程序')
    } catch (error) {
      useStore.getState().notify(`未退出：${error instanceof Error ? error.message : '请重试'}`, 'error')
      quitPending.current = false
      setQuitStatus('')
    }
  }
  const [wizardTemplates, setWizardTemplates] = useState<string[] | undefined>()
  const [wizardArticle, setWizardArticle] = useState<{ text: string; images: Asset[] }>()
  const [moreOpen, setMoreOpen] = useState(false)
  const moreRef = useRef<HTMLDivElement>(null)
  const moreButton = useRef<HTMLButtonElement>(null)
  const closeSecondaryModal = () => {
    setModal('')
    // The phone disclosure in workspace-responsive.css collapses on return.
    // On wider screens keep the opener visible so Modal can restore focus.
    if (window.matchMedia?.('(max-width: 700px)').matches) {
      setMoreOpen(false)
      moreButton.current?.focus()
    }
  }
  useEffect(() => {
    if (!moreOpen || modal) return
    const outside = (event: PointerEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setMoreOpen(false)
      moreButton.current?.focus()
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', escape)
    }
  }, [moreOpen, modal])

  useEffect(() => {
    // 从「模板」面板打开时带上预选的模板
    const open = (e: Event) => {
      setWizardArticle(undefined)
      setWizardTemplates((e as CustomEvent<{ templateIds?: string[] }>).detail?.templateIds)
      setModal('import')
    }
    const ai = () => setModal('ai')
    window.addEventListener('open-import', open)
    window.addEventListener('open-ai-settings', ai)
    return () => {
      window.removeEventListener('open-import', open)
      window.removeEventListener('open-ai-settings', ai)
    }
  }, [])
  return (
    <>
    <header className="toolbar">
      <div className="brand"><span className="brand-mark" aria-hidden="true">X</span><span>Xiora <b>AI</b> Studio</span></div>
      <input className="title-input" value={doc.title} onChange={(e) => setDocFields({ title: e.target.value }, 'title')} aria-label="文章标题" />
      <span className={`save ${saveStatus}`} title={saveError} data-testid="save-status">
        {{ saved: '已保存', dirty: '未保存', saving: '保存中…', error: '保存失败' }[saveStatus]}
      </span>
      <div className="spacer" />

      <button className="toolbar-undo" onClick={undo} disabled={!canUndo} title="撤销 Ctrl+Z" aria-label="撤销"><span aria-hidden="true">↶</span><span className="toolbar-action-label"> 撤销</span></button>
      <button className="toolbar-redo" onClick={redo} disabled={!canRedo} title="重做 Ctrl+Y" aria-label="重做"><span aria-hidden="true">↷</span><span className="toolbar-action-label"> 重做</span></button>
      <button onClick={() => setModal('article')} data-testid="open-article-import"><span className="toolbar-legacy-icon" aria-hidden="true">⤓ </span><span className="toolbar-label-full">导入推文</span><span className="toolbar-label-short" aria-hidden="true">导入</span></button>
      <button className="accent" onClick={() => (setWizardTemplates(undefined), setWizardArticle(undefined), setModal('import'))} data-testid="open-import"><span className="toolbar-legacy-icon" aria-hidden="true">✨ </span><span className="toolbar-label-full">AI 一键排版</span><span className="toolbar-label-short" aria-hidden="true">AI 排版</span></button>
      <button onClick={() => setModal('preview')} data-testid="open-preview"><span className="toolbar-legacy-icon" aria-hidden="true">📱 </span><span className="toolbar-label-full">手机预览</span><span className="toolbar-label-short" aria-hidden="true">预览</span></button>
      <div className="toolbar-overflow" ref={moreRef} data-open={moreOpen}>
        <button ref={moreButton} className="toolbar-more" type="button" data-testid="toolbar-more"
          aria-expanded={moreOpen} aria-controls="toolbar-secondary" onClick={() => setMoreOpen(!moreOpen)}>更多</button>
        <div className="toolbar-secondary" id="toolbar-secondary">
          <ColorModeControl />
          <button onClick={() => (saveNow(), setModal('versions'))}>历史版本</button>
          <button onClick={() => setModal('project-backup')}>项目和素材备份</button>
          <button onClick={() => setModal('data')} data-testid="open-data" title="数据保存位置、备份与恢复、从旧版本迁移">数据与备份</button>
          {appInfo?.canQuit && <button data-testid="quit-app" disabled={!!quitStatus} onClick={() => void quitDesktop()}>{quitStatus ? '正在保存并退出…' : '保存并退出程序'}</button>}
          <button onClick={() => setModal('ai')} data-testid="open-ai-settings"><span className="toolbar-legacy-icon" aria-hidden="true">⚙ </span>AI 模型</button>
        </div>
      </div>
      <button className="primary" onClick={() => setModal('export')} data-testid="open-export"><span className="toolbar-label-full">导出 / 发布</span><span className="toolbar-label-short" aria-hidden="true">导出</span></button>
      {modal === 'preview' && <PhonePreview html={compileDoc(doc).html} title="手机预览" onClose={() => setModal('')} />}
      {modal === 'versions' && <VersionsModal onClose={closeSecondaryModal} />}
      {modal === 'export' && <ExportModal onClose={() => setModal('')} />}
      {modal === 'ai' && <AiSettingsModal onClose={closeSecondaryModal} />}
      {modal === 'project-backup' && (
        <Suspense fallback={null}>
          <ProjectBackupModal onClose={closeSecondaryModal} />
        </Suspense>
      )}
      {modal === 'data' && <DataModal info={appInfo} onClose={closeSecondaryModal} />}
      {modal === 'article' && (
        <Suspense fallback={null}>
          <ArticleImportModal onClose={() => setModal('')} onRelayout={article => { setWizardTemplates(undefined); setWizardArticle(article); setModal('import') }} />
        </Suspense>
      )}
      {modal === 'import' && (
        <Suspense fallback={null}>
          <ImportWizard onClose={() => setModal('')} initialTemplates={wizardTemplates} initialText={wizardArticle?.text} initialImages={wizardArticle?.images} />
        </Suspense>
      )}
    </header>
      {quitStatus === 'accepted' && <div className="quit-screen" role="status" data-testid="quit-screen">
        <div><h2>退出请求已确认</h2><p>当前内容已保存，可以关闭此页面。</p></div>
      </div>}
      {saveConflict && <div role="alert" className="save-conflict">
        <span>其他页面已修改此稿。你的内容仍在当前页。</span>
        <button disabled={saveStatus === 'saving'} onClick={() => void saveConflictCopy()}>另存冲突副本</button>
        <button onClick={() => setModal('export')}>导出当前内容</button>
      </div>}
    </>
  )
}
