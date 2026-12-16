import { create } from 'zustand'
import { getProposalItemIssue, rebaseProposalOp } from './proposalSafety'
import { cloneBlock, createBlock, newId, normalizeBlocks } from '../core/blocks'
import { applyOp, limitToSelection, validateOp } from '../core/ops'
import { allThemes, registerTheme } from '../core/themes'
import { findBlock, insertBlocksAt, insertionPoint, moveBlockTo, removeBlockById, replaceBlockWith, requiresTopLevel, updateBlock } from '../core/tree'
import type { Block, BlockType, Doc, DocOp, Theme } from '../core/types'
import { api, ApiError } from './api'

const HISTORY_LIMIT = 100

export interface ProposalItem {
  op: DocOp
  status: 'pending' | 'accepted' | 'rejected' | 'stale'
  error?: string
}
export interface Proposal {
  summary: string
  items: ProposalItem[]
  errors: string[]
  selectionPolicy?: 'strict' | 'filter'
  ignoredOps?: number
  /** 生成提案时的文档，用于显示差异 */
  base: Doc
}

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error'

interface State {
  doc: Doc
  selectedId: string | null
  selectedIds: string[]
  editingId: string | null
  past: Doc[]
  future: Doc[]
  lastCoalesce: { key: string; at: number } | null
  saveStatus: SaveStatus
  saveError: string
  saveConflict: boolean
  savedRevision?: string
  proposal: Proposal | null
  themes: Theme[]
  toast: { text: string; kind: 'ok' | 'error' } | null
  /** 正在点选子结构的模块 */
  pickingId: string | null
  /** 插入组件时统一到本文配色 */
  matchColors: boolean

  /** 所有文档修改的唯一入口：记录历史 */
  commit: (next: Doc, coalesceKey?: string) => void
  load: (doc: Doc) => void
  select: (id: string | null, options?: { toggle?: boolean }) => void
  setEditing: (id: string | null) => void
  setPicking: (id: string | null) => void
  setMatchColors: (on: boolean) => void
  updateProps: (id: string, props: Record<string, any>, coalesceKey?: string) => void
  /** index 省略时插在选中模块之后；选中的是大型文本框（或框内模块）时插入框内 */
  insertBlock: (typeOrBlock: BlockType | Block, index?: number, parentId?: string | null) => string
  insertBlocks: (blocks: Block[], index?: number) => void
  removeBlock: (id: string) => void
  removeSelected: () => void
  /** 用几个模块替换一个模块（拆开模块），可撤销 */
  replaceBlock: (id: string, blocks: Block[]) => void
  duplicateBlock: (id: string) => void
  /** 在同一层内移动 */
  moveBlock: (id: string, to: number) => void
  /** 移到某个文本框内（parentId）或顶层（null） */
  moveBlockTo: (id: string, parentId: string | null, index: number) => void
  setDocFields: (fields: Partial<Doc>, coalesceKey?: string) => void
  undo: () => void
  redo: () => void
  /** selectedId：用户选中了模块时，只接受落在这个模块上的操作 */
  propose: (summary: string, rawOps: any[], selectedId?: string | string[] | null, meta?: { selectionPolicy?: 'strict' | 'filter'; ignoredOps?: number }) => void
  resolveProposal: (index: number | 'all', status: 'accepted' | 'rejected', expectedProposal?: Proposal) => void
  clearProposal: () => void
  refreshThemes: () => void
  notify: (text: string, kind?: 'ok' | 'error') => void
}

/** 修复从服务器、版本或模板读入的文档 */
export function normalizeDoc(raw: Doc): Doc {
  const now = Date.now()
  const s = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    ...raw,
    id: s(raw.id) || newId(),
    title: s(raw.title),
    author: s(raw.author),
    digest: s(raw.digest),
    themeId: s(raw.themeId) || 'tsinghua-purple',
    cover: raw.cover && typeof raw.cover.src === 'string' ? raw.cover : undefined,
    blocks: normalizeBlocks(raw.blocks),
    createdAt: Number(raw.createdAt) || now,
    updatedAt: Number(raw.updatedAt) || now,
  }
}

export function emptyDoc(): Doc {
  const now = Date.now()
  return {
    id: newId(),
    title: '未命名推文',
    author: '',
    digest: '',
    themeId: 'tsinghua-purple',
    blocks: [createBlock('cover'), createBlock('heading'), createBlock('paragraph'), createBlock('ending')],
    createdAt: now,
    updatedAt: now,
  }
}

/** Keep every UI selection reference valid after structural edits/history restoration. */
function selectionFor(doc:Doc,state:Pick<State,'selectedId'|'selectedIds'|'editingId'|'pickingId'>) {
  const valid=(id:string|null)=>id && findBlock(doc.blocks,id)?id:null
  const selectedIds=[...new Set(state.selectedIds)].filter(id=>valid(id))
  const selectedId=selectedIds.includes(state.selectedId ?? '')?state.selectedId:selectedIds.at(-1) ?? null
  return { selectedIds,selectedId, editingId:valid(state.editingId), pickingId:valid(state.pickingId) }
}

let loadGeneration = 0

export const useStore = create<State>((set, get) => ({
  doc: emptyDoc(),
  selectedId: null,
  selectedIds: [],
  editingId: null,
  past: [],
  future: [],
  lastCoalesce: null,
  saveStatus: 'saved',
  saveError: '',
  saveConflict: false,
  savedRevision: undefined,
  proposal: null,
  themes: allThemes(),
  toast: null,
  pickingId: null,
  matchColors: false,

  commit(next, coalesceKey) {
    const { doc, past, lastCoalesce } = get()
    const now = Date.now()
    const merge = coalesceKey && lastCoalesce?.key === coalesceKey && now - lastCoalesce.at < 1500
    set({
      doc: { ...next, updatedAt: now },
      ...selectionFor(next,get()),
      past: merge ? past : [...past, doc].slice(-HISTORY_LIMIT),
      future: [],
      lastCoalesce: coalesceKey ? { key: coalesceKey, at: now } : null,
      saveStatus: get().saveConflict ? 'error' : 'dirty',
    })
  },
  load(raw) {
    loadGeneration++
    clearTimeout(timer)
    // 加载时修复历史数据（例如旧版本保存的、字段类型不对的 AI 修改）
    const doc = normalizeDoc(raw)
    const repaired = JSON.stringify(doc.blocks) !== JSON.stringify(raw.blocks)
    set({ doc, savedRevision: raw.revision, saveConflict: false, saveError: '', past: [], future: [], selectedId: null, selectedIds: [], editingId: null, pickingId: null, proposal: null, saveStatus: repaired ? 'dirty' : 'saved', lastCoalesce: null })
    if (repaired) {
      void saveNow()
      get().notify('已自动修复文档中格式异常的模块')
    }
  },
  select(id,options) {
    const state=get()
    const valid=id && findBlock(state.doc.blocks,id)?id:null
    const selectedIds=!valid?[]:options?.toggle?(state.selectedIds.includes(valid)?state.selectedIds.filter(value=>value!==valid):[...state.selectedIds,valid]):[valid]
    const selectedId=selectedIds.at(-1) ?? null
    set({ selectedIds,selectedId,editingId:selectedIds.length===1 && state.editingId===selectedId?state.editingId:null,pickingId:selectedIds.length===1 && state.pickingId===selectedId?state.pickingId:null })
  },
  setEditing(id) {
    if(id)get().select(id)
    set({editingId:id && findBlock(get().doc.blocks,id)?id:null,pickingId:null})
  },
  setPicking(id) {
    if(id)get().select(id)
    set({pickingId:id && findBlock(get().doc.blocks,id)?id:null,editingId:null})
  },
  setMatchColors: (on) => set({ matchColors: on }),
  updateProps(id, props, coalesceKey) {
    const { doc, commit } = get()
    commit({ ...doc, blocks: updateBlock(doc.blocks, id, (b) => ({ ...b, props: { ...b.props, ...props } }) as Block) }, coalesceKey)
  },
  insertBlock(typeOrBlock, index, parentId = null) {
    const { doc, selectedId, commit } = get()
    const block = typeof typeOrBlock === 'string' ? createBlock(typeOrBlock) : typeOrBlock
    const topLevel = requiresTopLevel(block)
    const at = index === undefined ? insertionPoint(doc.blocks, selectedId, topLevel) : { parentId: topLevel ? null : parentId, index }
    commit({ ...doc, blocks: insertBlocksAt(doc.blocks, at.parentId, at.index, [block]) })
    get().select(block.id)
    return block.id
  },
  insertBlocks(list, index) {
    const { doc, selectedId, commit } = get()
    const blocks = normalizeBlocks(list).map(cloneBlock)
    const at = index === undefined ? insertionPoint(doc.blocks, selectedId, blocks.some(requiresTopLevel)) : { parentId: null, index }
    commit({ ...doc, blocks: insertBlocksAt(doc.blocks, at.parentId, at.index, blocks) })
  },
  removeBlock(id) {
    const { doc, commit, selectedId, selectedIds } = get()
    const at = findBlock(doc.blocks, id)
    if (!at) return
    const siblings = at.parent ? at.parent.props.children : doc.blocks
    commit({ ...doc, blocks: removeBlockById(doc.blocks, id) })
    if (selectedIds.length===1 && selectedId === id) get().select(siblings[at.index + 1]?.id ?? siblings[at.index - 1]?.id ?? at.parent?.id ?? null)
  },
  removeSelected() {
    const {doc,selectedIds,commit}=get()
    if(!selectedIds.length)return
    let blocks=doc.blocks
    for(const id of selectedIds) blocks=removeBlockById(blocks,id)
    if(blocks!==doc.blocks)commit({...doc,blocks})
    get().select(null)
  },
  replaceBlock(id, list) {
    const { doc, commit } = get()
    if (!findBlock(doc.blocks, id) || !list.length) return
    commit({ ...doc, blocks: replaceBlockWith(doc.blocks, id, list) })
    get().select(list[0].id)
  },
  duplicateBlock(id) {
    const { doc, commit } = get()
    const at = findBlock(doc.blocks, id)
    if (!at) return
    const copy = cloneBlock(at.block)
    commit({ ...doc, blocks: insertBlocksAt(doc.blocks, at.parent?.id ?? null, at.index + 1, [copy]) })
    get().select(copy.id)
  },
  moveBlock(id, to) {
    const { doc, commit } = get()
    const at = findBlock(doc.blocks, id)
    if (!at) return
    if (!at.parent) commit(applyOp(doc, { op: 'move', id, to }))
    else commit({ ...doc, blocks: moveBlockTo(doc.blocks, id, at.parent.id, to) })
  },
  moveBlockTo(id, parentId, index) {
    const { doc, commit } = get()
    const next = moveBlockTo(doc.blocks, id, parentId, index)
    if (next !== doc.blocks) commit({ ...doc, blocks: next })
  },
  setDocFields(fields, coalesceKey) {
    get().commit({ ...get().doc, ...fields }, coalesceKey)
  },
  undo() {
    const { past, doc, future, proposal } = get()
    if (!past.length) return
    if (proposal) { set({ proposal: null }); get().notify('已撤销，AI 审阅已关闭，请重新生成建议') }
    set({ ...selectionFor(past[past.length - 1],get()), pickingId:null, doc: past[past.length - 1], past: past.slice(0, -1), future: [doc, ...future], lastCoalesce: null, saveStatus: 'dirty', editingId: null })
  },
  redo() {
    const { past, doc, future, proposal } = get()
    if (!future.length) return
    if (proposal) { set({ proposal: null }); get().notify('已重做，AI 审阅已关闭，请重新生成建议') }
    set({ ...selectionFor(future[0],get()), pickingId:null, doc: future[0], future: future.slice(1), past: [...past, doc], lastCoalesce: null, saveStatus: 'dirty', editingId: null })
  },

  propose(summary, rawOps, selectedId, meta) {
    const base = get().doc
    const items: ProposalItem[] = []
    const errors: string[] = []
    const scoped = limitToSelection(base, selectedId, rawOps)
    for (const op of scoped.dropped) errors.push(`${OP_NAME[op?.op as string] ?? '未知操作'}不在选中的模块上`)
    for (const raw of scoped.ops) {
      const { op, error } = validateOp(base, raw)
      if (op) items.push({ op, status: 'pending' })
      else errors.push(error!)
    }
    const selectionPolicy = meta?.selectionPolicy === 'strict' || meta?.selectionPolicy === 'filter' ? meta.selectionPolicy : undefined
    const ignoredOps = typeof meta?.ignoredOps === 'number' && Number.isSafeInteger(meta.ignoredOps) && meta.ignoredOps >= 0 ? meta.ignoredOps : undefined
    set({ proposal: { summary, items, errors, base, ...(selectionPolicy && { selectionPolicy }), ...(ignoredOps !== undefined && { ignoredOps }) } })
  },
  resolveProposal(index, status, expectedProposal) {
    const { proposal, doc, commit } = get()
    if (!proposal || (expectedProposal && expectedProposal !== proposal)) return
    const targets = index === 'all' ? proposal.items.map((_, i) => i) : [index]
    let next = doc
    const items = [...proposal.items]
    let handled = false
    for (const i of targets) {
      if (!Number.isInteger(i) || !items[i] || items[i].status !== 'pending') continue
      handled = true
      if (status === 'accepted') {
        const working = { ...proposal, items }
        const issue = getProposalItemIssue(working, next, i)
        if (issue) { items[i] = { ...items[i], status: 'stale', error: issue }; continue }
        const rebased = rebaseProposalOp(working, next, i)
        const { op, error } = validateOp(next, rebased)
        if (!op) { items[i] = { ...items[i], status: 'stale', error: error ?? '此建议已失效' }; continue }
        // Validation must not give an accepted insertion a different anchor identity.
        if (op.op === 'insert' && rebased.op === 'insert') op.block.id = rebased.block.id
        next = applyOp(next, op)
      }
      items[i] = { ...items[i], status }
    }
    if (!handled) return
    if (next !== doc) commit(next)
    set({ proposal: { ...proposal, items } })
  },
  clearProposal: () => set({ proposal: null }),
  refreshThemes: () => set({ themes: allThemes() }),
  notify(text, kind = 'ok') {
    set({ toast: { text, kind } })
    setTimeout(() => {
      if (get().toast?.text === text) set({ toast: null })
    }, 3200)
  },
}))

/** 被丢弃的操作在提示里的叫法 */
const OP_NAME: Record<string, string> = { update: '修改其他模块', remove: '删除其他模块', insert: '在远处插入模块', move: '调整顺序', setTheme: '切换主题', setMeta: '修改文章信息' }

export const selectedBlock = (s: State) => findBlock(s.doc.blocks, s.selectedId)?.block ?? null


// ---------- 自动保存 ----------
let timer: ReturnType<typeof setTimeout> | undefined
useStore.subscribe((s, prev) => {
  if (s.doc === prev.doc || s.saveStatus !== 'dirty' || s.saveConflict) return
  clearTimeout(timer)
  timer = setTimeout(saveNow, 1200)
})

let activeSave: { generation: number; promise: Promise<boolean> } | undefined

/** True only when the current document, including its latest edits, is persisted. */
export function saveNow(): Promise<boolean> {
  clearTimeout(timer)
  if (useStore.getState().saveConflict) return Promise.resolve(false)
  if (activeSave?.generation === loadGeneration) return activeSave.promise
  const generation = loadGeneration
  const promise = persistCurrent(generation)
  activeSave = { generation, promise }
  void promise.finally(() => { if (activeSave?.promise === promise) activeSave = undefined })
  return promise
}

/** Save the latest edit for this draft before starting backup, reload or desktop quit. */
export async function flushSave(): Promise<void> {
  const generation = loadGeneration
  for (let i = 0; i < 5; i++) {
    const saved = await saveNow()
    if (generation !== loadGeneration) throw new Error('当前稿件已切换，请重新操作')
    if (saved) return
    const { saveStatus, saveError, saveConflict } = useStore.getState()
    if (saveStatus === 'error' || saveConflict) throw new Error(saveError || '保存失败')
  }
  throw new Error('内容仍在变化，请停止编辑后再试')
}

async function persistCurrent(generation: number): Promise<boolean> {
  const { doc, savedRevision } = useStore.getState()
  useStore.setState({ saveStatus: 'saving' })
  try {
    const saved = await api.saveProject({ ...doc, revision: savedRevision })
    if (generation !== loadGeneration) return false
    useStore.setState({ savedRevision: saved.revision, saveError: '' })
    if (useStore.getState().doc === doc) {
      useStore.setState({ saveStatus: 'saved' })
      return true
    }
    useStore.setState({ saveStatus: 'dirty' })
    timer = setTimeout(saveNow, 800)
    return false
  } catch (e: any) {
    if (generation === loadGeneration) useStore.setState({ saveStatus: 'error', saveError: e.message, saveConflict: e instanceof ApiError && e.status === 409 })
    return false
  }
}

let copyingConflict = false

/** Preserve local edits under a new ID, never force-overwrite the winning draft. */
export async function saveConflictCopy(): Promise<boolean> {
  if (!useStore.getState().saveConflict || copyingConflict) return false
  copyingConflict = true
  clearTimeout(timer)
  const { doc } = useStore.getState()
  const generation = loadGeneration
  const copy = { ...doc, id: newId(), revision: undefined, title: `${doc.title}（冲突副本）` }
  useStore.setState({ saveStatus: 'saving' })
  try {
    const saved = await api.saveProject(copy)
    if (generation !== loadGeneration) return false
    const current = useStore.getState().doc
    const unchanged = current === doc
    useStore.getState().load({ ...current, id: copy.id, title: `${current.title}（冲突副本）`, revision: saved.revision })
    useStore.setState({ saveStatus: unchanged ? 'saved' : 'dirty' })
    if (!unchanged) timer = setTimeout(saveNow, 800)
    useStore.getState().notify('当前内容已另存为副本，原稿保留其他页面的修改。')
    return unchanged
  } catch (e: any) {
    if (generation === loadGeneration) useStore.setState({ saveStatus: 'error', saveError: e.message })
    return false
  } finally {
    copyingConflict = false
  }
}

/** Use before replacing the current document or reloading the page. */
export async function saveBeforeLeave(): Promise<boolean> {
  if (await saveNow()) return true
  const { saveStatus, saveError, notify } = useStore.getState()
  notify(saveStatus === 'error'
    ? `保存失败，已保留当前内容，请重试或先导出备份：${saveError}`
    : '还有新修改未保存，已保留当前内容，请保存完成后重试。', 'error')
  return false
}

export async function loadCustomThemes() {
  try {
    for (const t of await api.themes()) registerTheme(t)
    useStore.getState().refreshThemes()
  } catch {
    /* 服务器未启动时只使用内置主题 */
  }
}
