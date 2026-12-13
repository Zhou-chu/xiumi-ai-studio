import type { ArticleImageResult } from '../../server/articleImages'
import type { ComponentDraft, LibraryComponent } from '../core/components'
import type { RoleId } from '../core/roles'
import type { TemplateMemory } from '../core/templateMemory'
import type { Block, Doc, ImageRef, Theme } from '../core/types'

export interface Asset {
  id: string
  file: string
  name: string
  width: number
  height: number
  size: number
  createdAt: number
}
export interface ProjectSummary {
  id: string
  title: string
  updatedAt: number
  themeId: string
  blockCount: number
}
export interface VersionSummary {
  id: string
  label: string
  createdAt: number
  blockCount: number
}
export interface AiProfile {
  id: string
  name: string
  provider: 'openai' | 'anthropic'
  baseUrl: string
  apiKey: string
  model: string
  jsonMode: boolean
  /** 思考强度；空 = 不发送，用模型默认值 */
  reasoningEffort?: string
  /** 检测或上游返回的、这个模型接受的思考强度 */
  efforts?: string[]
  /** 上下文窗口（token，0 = 未知） */
  contextWindow?: number
  /** 单次最大输出（token，0 = 未知） */
  maxOutputTokens?: number
  /** 额外的请求参数（JSON 对象） */
  extraBody?: string
  hasKey?: boolean
  readonly?: boolean
}
export interface ModelInfo {
  id: string
  name?: string
  contextWindow?: number
  maxOutput?: number
  efforts?: string[]
  reasoningEfforts?: string[]
}
export interface EffortProbe {
  baseError?: string
  supported: string[]
  rejected: { effort: string; message: string }[]
  ignored: boolean
}
export interface AiSettings {
  activeId: string
  profiles: AiProfile[]
}
export interface AiStatus {
  enabled: boolean
  provider: string
  model: string
  name: string
  profileId: string
}
export interface Template {
  id: string
  name: string
  blocks: Block[]
  themeId?: string
  themeOverrides?: Doc['themeOverrides']
  /** 模块 id → 标准名称（用户确认过的）；没有时套用前自动识别 */
  roles?: Record<string, RoleId>
  /** 套用时做过的选择，下次沿用 */
  memory?: TemplateMemory
  createdAt: number
}

export interface AppInfo {
  app: string
  version: string
  /** 是否为打包版（Xiora AI Studio.exe） */
  packaged: boolean
  port: number | null
  dataDir: string
  envFile: string
  envExists: boolean
  logDir: string
  canQuit: boolean
  canOpenFolder: boolean
}
export interface MergePlanView {
  source: string
  target: string
  counts: Record<string, { add: number; skip: number; label: string }>
  ignored: number
  ai: { add: string[]; skip: string[]; withKeys: boolean }
  env: { source: string; target: string; action: 'copy' | 'exists' } | null
}
export interface MergeResult {
  copied: number
  skipped: number
  aiAdded: number
  envCopied: boolean
}

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message) }
}

async function req<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const init: RequestInit = { method, ...(signal ? { signal } : {}) }
  if (body instanceof FormData) init.body = body
  else if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers = { 'content-type': 'application/json' }
  }
  const res = import.meta.env.MODE === 'preview'
    ? await (await import('./staticPreview')).previewRequest(url, init)
    : await fetch(url, init)
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new ApiError(data?.error ?? `${res.status} ${res.statusText}`, res.status)
  }
  // A failed/aborted success body is not an empty document or project list.
  return await res.json() as T
}

export const assetRef = (a: Asset): ImageRef => ({ src: `/media/${a.file}`, assetId: a.id, alt: a.name, width: a.width, height: a.height })

// Match the server's resource-ID grammar before interpolating into a route.
// Encoding alone is insufficient: URL parsers normalize dot path segments.
function resourceId(value: string): string {
  if (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)) throw new ApiError('Invalid resource ID', 400)
  return encodeURIComponent(value)
}

export const api = {
  assets: () => req<Asset[]>('GET', '/api/assets'),
  uploadAssets(files: File[] | FileList) {
    const fd = new FormData()
    for (const f of Array.from(files)) fd.append('files', f)
    return req<Asset[]>('POST', '/api/assets', fd)
  },
  cropAsset: async (id: string, box: { x: number; y: number; width: number; height: number }) => req<Asset>('POST', `/api/assets/${resourceId(id)}/crop`, box),
  deleteAsset: async (id: string) => req('DELETE', `/api/assets/${resourceId(id)}`),
  importFile(file: File) {
    const fd = new FormData()
    fd.append('file', file)
    return req<{ text: string; assets: Asset[] }>('POST', '/api/import', fd)
  },
  loadSample: () => req<{ text: string; assets: Asset[] }>('POST', '/api/samples/load'),

  projects: () => req<ProjectSummary[]>('GET', '/api/projects'),
  project: async (id: string) => req<Doc>('GET', `/api/projects/${resourceId(id)}`),
  saveProject: async (doc: Doc) => req<{ updatedAt: number; revision?: string }>('PUT', `/api/projects/${resourceId(doc.id)}`, doc),
  deleteProject: async (id: string) => req('DELETE', `/api/projects/${resourceId(id)}`),
  versions: async (id: string) => req<VersionSummary[]>('GET', `/api/projects/${resourceId(id)}/versions`),
  saveVersion: async (doc: Doc, label: string) => req<VersionSummary>('POST', `/api/projects/${resourceId(doc.id)}/versions`, { doc, label }),
  version: async (pid: string, vid: string) => req<{ doc: Doc }>('GET', `/api/projects/${resourceId(pid)}/versions/${resourceId(vid)}`),

  templates: () => req<Template[]>('GET', '/api/templates'),
  saveTemplate: (name: string, blocks: Block[], theme?: Pick<Doc, 'themeId' | 'themeOverrides'>) =>
    req<Template>('POST', '/api/templates', { name, blocks, themeId: theme?.themeId, themeOverrides: theme?.themeOverrides }),
  deleteTemplate: async (id: string) => req('DELETE', `/api/templates/${resourceId(id)}`),
  updateTemplate: async (id: string, patch: { name?: string; roles?: Record<string, RoleId>; memory?: TemplateMemory | null }) => req<Template>('PUT', `/api/templates/${resourceId(id)}`, patch),
  roleMemory: () => req<Record<string, RoleId>>('GET', '/api/role-memory'),
  saveRoleMemory: (patch: { set?: Record<string, RoleId>; remove?: string[] }) => req<Record<string, RoleId>>('PUT', '/api/role-memory', patch),
  components: () => req<LibraryComponent[]>('GET', '/api/components'),
  saveComponent: (draft: ComponentDraft) => req<{ component: LibraryComponent; duplicate: boolean }>('POST', '/api/components', draft),
  updateComponent: async (id: string, patch: { name?: string; tags?: string[]; kind?: string; role?: RoleId }) => req<LibraryComponent>('PUT', `/api/components/${resourceId(id)}`, patch),
  deleteComponent: async (id: string) => req('DELETE', `/api/components/${resourceId(id)}`),
  themes: () => req<Theme[]>('GET', '/api/themes'),
  saveTheme: (t: Theme) => req('POST', '/api/themes', t),
  deleteTheme: async (id: string) => req('DELETE', `/api/themes/${resourceId(id)}`),

  aiStatus: () => req<AiStatus>('GET', '/api/ai/status'),
  aiSettings: () => req<AiSettings>('GET', '/api/settings/ai'),
  saveAiSettings: (s: { activeId: string; profiles: AiProfile[] }) => req<AiSettings>('PUT', '/api/settings/ai', s),
  testAi: (p: AiProfile) => req<{ ok: boolean; reply: unknown; ms: number }>('POST', '/api/settings/ai/test', p),
  aiModels: async (p: AiProfile): Promise<ModelInfo[]> => {
    const r = await req<ModelInfo[] | { models: ModelInfo[] }>('POST', '/api/settings/ai/models', p)
    const models = Array.isArray(r) ? r : r?.models
    if (!Array.isArray(models)) throw new Error('服务未返回有效的模型列表')
    return models
  },
  probeEffort: (p: AiProfile) => req<EffortProbe>('POST', '/api/settings/ai/probe-effort', p),
  aiOutline: (text: string, imageNames: string[], imageNotes: string[] = [], profileId?: string) => req<any>('POST', '/api/ai/outline', { text, imageNames, imageNotes, profileId }),
  aiDesign: (brief: unknown, hint: string, profileId?: string) => req<{ designs: any[] }>('POST', '/api/ai/design', { brief, hint, profileId }),
  aiCopywrite: (body: { brief: string; style: string; length: string; levels: number; extra: string; previous?: string; revise?: string; profileId?: string }) => req<{ markdown?: string }>('POST', '/api/ai/copywrite', body),
  aiEnrichCopy: (body: { text: string; photos: unknown[]; keep: string[]; profileId?: string }) => req<{ markdown?: string; changes?: string[] }>('POST', '/api/ai/enrich-copy', body),
  aiPlacePhotos: (body: unknown) => req<{ placements?: unknown[] }>('POST', '/api/ai/place-photos', body),
  aiSuggestInstruction: (context: unknown, profileId?: string, selectedId?: string | string[], signal?: AbortSignal) => req<{ suggestion: string }>('POST', '/api/ai/suggest-instruction', { context, profileId, ...(Array.isArray(selectedId) ? { selectedIds: selectedId } : { selectedId }) }, signal),
  aiEdit: (context: unknown, instruction: string, profileId?: string, selectedId?: string | string[]) => req<{ summary: string; ops: any[]; selectionPolicy?: 'strict' | 'filter'; ignoredOps?: number }>('POST', '/api/ai/edit', { context, instruction, profileId, ...(Array.isArray(selectedId) ? { selectedIds: selectedId } : { selectedId }) }),
  fetchReference: (url: string) => req<{ html: string }>('POST', '/api/reference/fetch', { url }),
  fetchArticle: (url: string) => req<{ html: string }>('POST', '/api/article/fetch', { url }),
  importArticleImages: (urls: string[]) => req<ArticleImageResult[]>('POST', '/api/assets/import-article', { urls }),
  fetchAssets: (urls: string[]) => req<Record<string, Asset>>('POST', '/api/assets/fetch', { urls }),

  appInfo: () => req<AppInfo>('GET', '/api/app/info'),
  openFolder: (target: 'data' | 'logs' | 'env') => req<{ opened: boolean; path: string }>('POST', '/api/app/open', { target }),
  quit: () => req<{ ok: boolean }>('POST', '/api/app/quit', {}),
  restoreUpload(file: File) {
    const fd = new FormData()
    fd.append('file', file)
    return req<{ token: string; plan: MergePlanView }>('POST', '/api/data/restore', fd)
  },
  restoreApply: (token: string) => req<MergeResult>('POST', `/api/data/restore/${resourceId(token)}/apply`, {}),
  migratePreview: (path: string) => req<{ plan: MergePlanView }>('POST', '/api/data/migrate/preview', { path }),
  migrateApply: (path: string) => req<MergeResult>('POST', '/api/data/migrate/apply', { path }),

  replayGlyphs: (images: string[]) => req<Record<string, string>>('POST', '/api/replay/glyphs', { images }),

  wechatStatus: () => req<{ configured: boolean; appid: string }>('GET', '/api/wechat/status'),
  wechatUploadImages: (urls: string[]) => req<Record<string, string>>('POST', '/api/wechat/upload-images', { urls }),
  wechatDraft: (body: { title: string; author: string; digest: string; html: string; cover: string; confirm: true }) =>
    req<{ media_id: string }>('POST', '/api/wechat/draft', body),
}
