/**
 * 纯逻辑：不依赖 React / DOM / localStorage，客户端与 Node 测试共用。
 * build.mjs 会把本文件内联进 client.js 的 factory 中（去掉 export 关键字）。
 */

/** 选中工作区集合的本地存储键（JSON 字符串数组）。 */
export const SELECTION_STORAGE_KEY = 'dsh-workspace-filter.selection.v1'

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
 * 决定一条会话行是否可见：有筛选时只保留属于所选工作区的会话（未归属会话同时隐藏）。
 * 单列表、按工作区、按工作区树三种分组共用同一规则。
 */
export function decideRowVisibility({ filtering, selectedSet, ownerMap, sessionId }) {
  if (!filtering) return true
  return selectedSet.has(ownerMap.get(sessionId))
}

/**
 * 决定一个工作区分组行（data-row-key="workspace:<groupKey>"）是否可见：
 * 有筛选时只显示所选工作区的分组，未分组等其他分组隐藏。
 */
export function decideGroupVisibility({ filtering, selectedSet, groupKey }) {
  if (!filtering) return true
  return selectedSet.has(groupKey)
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

/**
 * 按关键字过滤工作区列表：空白分隔的每个关键词都需出现在显示名或路径中（忽略大小写）。
 * 查询为空时原样返回列表。
 */
export function filterWorkspaces(items, query, fallbackLabel = '') {
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return items
  return items.filter((workspace) => {
    const label = workspaceLabel(workspace, fallbackLabel).toLowerCase()
    const path = typeof workspace?.path === 'string' ? workspace.path.toLowerCase() : ''
    return terms.every((term) => label.includes(term) || path.includes(term))
  })
}

/**
 * 汇总工作区内的会话状态（数据源为宿主 uiSession.sessionStatus 快照）：
 * 是否有会话正在运行、有未读完成 / 未读失败。已归档会话不参与，与宿主会话行一致。
 */
export function workspaceActivity(workspace, statuses, archivedIds) {
  let running = false
  let completed = false
  let failed = false
  for (const sessionId of workspace?.sessionIds || []) {
    if (archivedIds && typeof archivedIds.has === 'function' && archivedIds.has(sessionId)) continue
    const status = statuses && typeof statuses.get === 'function' ? statuses.get(sessionId) : undefined
    if (!status) continue
    if (status.running === true) running = true
    if (status.completionUnread === true) {
      if (status.completionFailed === true) failed = true
      else completed = true
    }
  }
  return { running, completed, failed }
}

/** 选择模式：多选（默认）或单选。 */
export const MODE_STORAGE_KEY = 'dsh-workspace-filter.mode.v1'

export function parseMode(raw) {
  return raw === 'single' ? 'single' : 'multi'
}

/**
 * 侧边栏会话标题文案：未选工作区（全部会话）→ allText；
 * 单选且已选 → 工作区名称；多选且已选 → multiText。
 */
export function resolveSectionTitle({ mode, selectedCount, workspaceTitle, allText, multiText }) {
  if (!selectedCount) return allText
  if (mode === 'single') return workspaceTitle
  return multiText
}
