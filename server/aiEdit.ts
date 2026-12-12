type EditSelection = string | string[] | undefined

/** Accept both request formats without letting either silently broaden selection. */
export function resolveEditSelection(context: { focus?: { id?: unknown; ids?: unknown } } | undefined, requestedId?: unknown, requestedIds?: unknown): EditSelection {
  const invalid = (): never => { throw Object.assign(new Error('无效的选中模块，请重新选择'), { status: 400 }) }
  const validId = (id: unknown): id is string => typeof id === 'string' && id.length > 0
  const list = (value: unknown): string[] => {
    if (!Array.isArray(value) || !value.length || !value.every(validId) || new Set(value).size !== value.length) return invalid()
    return value
  }
  const same = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id))
  const focus = context?.focus
  if (focus !== undefined && (!focus || (focus.id === undefined && focus.ids === undefined))) invalid()
  if (focus?.id !== undefined && !validId(focus.id)) invalid()
  const requested = Array.isArray(requestedId) ? list(requestedId) : requestedId
  if (requested !== undefined && !Array.isArray(requested) && !validId(requested)) invalid()
  const explicit = requestedIds === undefined ? undefined : list(requestedIds)
  const focused = focus?.ids === undefined ? undefined : list(focus.ids)
  const ids = explicit ?? (Array.isArray(requested) ? requested : focused)
  if (ids) {
    if ((focused && !same(focused, ids)) || (Array.isArray(requested) && !same(requested, ids))) invalid()
    if (typeof requested === 'string' && (!ids.includes(requested) || (!explicit && ids.length !== 1))) invalid()
    if (validId(focus?.id) && (!ids.includes(focus.id) || (!focused && ids.length !== 1))) invalid()
    if (typeof requested === 'string' && validId(focus?.id) && requested !== focus.id) invalid()
    return [...ids]
  }
  if (typeof requested === 'string' && validId(focus?.id) && requested !== focus.id) invalid()
  return typeof requested === 'string' ? requested : validId(focus?.id) ? focus.id : undefined
}

/** Selection is an explicit boundary, not a suggestion the model can ignore. */
export function editPrompt(context: any, instruction: unknown, selectedId?: string | string[]): string {
  if (selectedId !== undefined) {
    const ids = Array.isArray(selectedId) ? selectedId : [selectedId]
    if (!ids.length || ids.some(id => typeof id !== 'string' || !id)) throw Object.assign(new Error('无效的选中模块'), { status: 400 })
    const contains = (blocks: any[], id: string): boolean => blocks.some((b) => b?.id === id || (Array.isArray(b?.props?.children) && contains(b.props.children, id)))
    if (!Array.isArray(context?.blocks) || !ids.every(id => contains(context.blocks, id))) {
      throw Object.assign(new Error('选中的模块已不存在，请重新选择'), { status: 400 })
    }
  }
  return `当前文档（模块按顺序排列）：\n${JSON.stringify(context)}\n\n${selectedId ? `仅修改选中模块 ${selectedId}。其他模块仅供背景参考；只允许对该 id 输出 update 操作，不得修改全文、主题、其他模块或增删移动模块。` : '修改范围：全文。'}\n\n用户指令：${String(instruction).slice(0, 2000)}`
}

export function scopeEditResult(result: any, selectedId?: string | string[]): any {
  if (selectedId && (!Array.isArray(result?.ops) || result.ops.some((op: any) => op?.op !== 'update' || !(Array.isArray(selectedId) ? selectedId : [selectedId]).includes(op?.id)))) {
    throw Object.assign(new Error('AI 返回的修改超出选中模块范围，未生成修改建议，请重试或切换到全文模式'), { status: 502 })
  }
  return result
}
