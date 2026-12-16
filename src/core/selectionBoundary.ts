import { findBlock } from './tree'
import type { Block, Doc } from './types'

/** Explicit document selection boundaries shared with AI editing. */
export function selectionScope(doc: Doc, selectedId: string | null | undefined): { ids: Set<string>; top: number } | null {
  const at = findBlock(doc.blocks, selectedId)
  if (!at) return null
  const outer = at.parent ?? at.block
  const ids = new Set<string>()
  const add = (b: Block) => {
    ids.add(b.id)
    if (b.type === 'box') b.props.children.forEach(add)
  }
  add(at.block)
  return { ids, top: doc.blocks.findIndex((b) => b.id === outer.id) }
}

type ScopeBlock = { id?: unknown; type?: unknown; props?: { children?: unknown } } | null

function childBlocks(block: ScopeBlock): ScopeBlock[] {
  const children = block?.type === 'box' ? block.props?.children : undefined
  return Array.isArray(children) ? children : []
}

/** One document level plus one text-box level, as in the editor's block tree. */
export function selectedUpdateIds(blocks: unknown, requested: string | string[]): Set<string> | null {
  const ids = Array.isArray(requested) ? requested : [requested]
  if (!Array.isArray(blocks) || !ids.length || new Set(ids).size !== ids.length) return null
  const roots: ScopeBlock[] = blocks
  const topById = new Map(roots.map(block => [block?.id, block]))
  const counts = new Map<string, number>()
  for (const block of roots.flatMap(root => [root, ...childBlocks(root)])) {
    if (typeof block?.id === 'string') counts.set(block.id, (counts.get(block.id) ?? 0) + 1)
  }
  const allowed = new Set<string>()
  for (const id of ids) {
    if (counts.get(id) !== 1) return null
    allowed.add(id)
    for (const child of childBlocks(topById.get(id) ?? null)) {
      if (typeof child?.id !== 'string') continue
      allowed.add(child.id)
    }
  }
  return [...allowed].every(id => counts.get(id) === 1) ? allowed : null
}

export function isSelectedUpdate(op: unknown, ids: ReadonlySet<string>): boolean {
  if (!op || typeof op !== 'object') return false
  const value = op as { op?: unknown; id?: unknown; props?: unknown }
  return value.op === 'update' && typeof value.id === 'string' && ids.has(value.id) &&
    (!value.props || typeof value.props !== 'object' || !Object.hasOwn(value.props, 'children'))
}

export function limitToSelection(doc: Doc, selectedId: string | string[] | null | undefined, rawOps: any[]): { ops: any[]; dropped: any[] } {
  if (selectedId == null) return { ops: rawOps, dropped: [] }
  const ids = selectedUpdateIds(doc.blocks, selectedId)
  return ids && rawOps.every(op => isSelectedUpdate(op, ids)) ? { ops: rawOps, dropped: [] } : { ops: [], dropped: rawOps }
}
