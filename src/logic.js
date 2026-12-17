/**
 * 纯逻辑：不依赖 React / DOM / localStorage，客户端与 Node 测试共用。
 * build.mjs 会把本文件内联进 client.js 的 factory 中（去掉 export 关键字）。
 */

/** 选中工作区集合的本地存储键（JSON 字符串数组）。 */
export const SELECTION_STORAGE_KEY = 'dsh-workspace-filter.selection.v1'
/** 内置侧边栏视图设置的存储前缀（可能带账户后缀）。 */
export const VIEW_STORE_PREFIX = 'dsh.workspace.view.v5'

/**
 * 解析持久化的工作区 id 数组；非法输入一律当作空选择（显示全部）。
 * @param raw JSON 字符串或已解析的值
 * @returns {string[]} 去重且保持原顺序的 id 列表
 */
export function parseSelection(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!Array.isArray(parsed)) return []
    const seen = new Set()
    const out = []
    for (const id of parsed) {
      if (typeof id !== 'string' || id === '' || seen.has(id)) continue
      seen.add(id)
      out.push(id)
    }
    return out
  } catch {
    return []
  }
}

/** 序列化选中集合（去重保序）。 */
export function serializeSelection(ids) {
  return JSON.stringify([...new Set(ids)])
}

/** 只保留仍然存在的工作区 id，避免已删除的工作区让筛选永远为空。 */
export function pruneSelection(selected, items) {
  const alive = new Set(items.map((workspace) => workspace.workspaceId))
  return selected.filter((id) => alive.has(id))
}

/** 会话 id → 所属工作区 id 的映射（以 Host 快照为准）。 */
export function buildOwnerMap(items) {
  const map = new Map()
  for (const workspace of items) {
    for (const sessionId of workspace.sessionIds || []) map.set(sessionId, workspace.workspaceId)
  }
  return map
}

/**
 * 决定一条会话行是否可见。
 * 仅在「有筛选」且「当前为单列表」时隐藏不属于所选工作区的会话（含未归属任何工作区的会话）。
 */
export function decideRowVisibility({ filtering, flat, selectedSet, ownerMap, sessionId }) {
  if (!filtering || !flat) return true
  return selectedSet.has(ownerMap.get(sessionId))
}

/**
 * 判定当前是否单列表分组：优先读视图存储里的 groupBy，读不到时退回 DOM 判断
 * （存在 workspace 行即不是单列表）。
 */
export function isFlatModeFromView(viewGroupBy, hasWorkspaceRows) {
  if (viewGroupBy === 'flat' || viewGroupBy === 'workspace' || viewGroupBy === 'workspace-tree') {
    return viewGroupBy === 'flat'
  }
  return !hasWorkspaceRows
}

/**
 * 计算「把 draggedId 拖到 targetId 的前/后」需要传给 workspace.insertBefore 的参数。
 * @returns {{ beforeId: string | undefined } | null} null 表示位置没有变化（无需调用 Host）
 */
export function computeInsertBefore(order, draggedId, targetId, place) {
  if (draggedId === targetId) return null
  const from = order.indexOf(draggedId)
  if (from < 0 || order.indexOf(targetId) < 0) return null
  const without = order.filter((id) => id !== draggedId)
  const targetIndex = without.indexOf(targetId)
  const insertAt = place === 'after' ? targetIndex + 1 : targetIndex
  if (insertAt === from) return null
  // insertAt 可能等于 without.length：此时不传 beforeId，Host 把工作区追加到末尾。
  return { beforeId: without[insertAt] }
}

/** 工作区显示名：标题为空时用本地化的默认名。 */
export function workspaceLabel(workspace, fallback) {
  const title = typeof workspace?.title === 'string' ? workspace.title.trim() : ''
  return title || fallback
}
