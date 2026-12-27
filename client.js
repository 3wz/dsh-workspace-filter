window.__ModuleLoader__.load({
  id: 'dsh-workspace-filter',
  factory(require) {
    /**
     * 纯逻辑：不依赖 React / DOM / localStorage，客户端与 Node 测试共用。
     * build.mjs 会把本文件内联进 client.js 的 factory 中（去掉 export 关键字）。
     */

    /** 选中工作区集合的本地存储键（JSON 字符串数组）。 */
    const SELECTION_STORAGE_KEY = 'dsh-workspace-filter.selection.v1'

    /**
     * 解析持久化的工作区 id 数组；非法输入一律当作空选择（显示全部）。
     * @param raw JSON 字符串或已解析的值
     * @returns {string[]} 去重且保持原顺序的 id 列表
     */
    function parseSelection(raw) {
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
    function serializeSelection(ids) {
      return JSON.stringify([...new Set(ids)])
    }

    /** 只保留仍然存在的工作区 id，避免已删除的工作区让筛选永远为空。 */
    function pruneSelection(selected, items) {
      const alive = new Set(items.map((workspace) => workspace.workspaceId))
      return selected.filter((id) => alive.has(id))
    }

    /** 会话 id → 所属工作区 id 的映射（以 Host 快照为准）。 */
    function buildOwnerMap(items) {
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
    function decideRowVisibility({ filtering, selectedSet, ownerMap, sessionId }) {
      if (!filtering) return true
      return selectedSet.has(ownerMap.get(sessionId))
    }

    /**
     * 决定一个工作区分组行（data-row-key="workspace:<groupKey>"）是否可见：
     * 有筛选时只显示所选工作区的分组，未分组等其他分组隐藏。
     */
    function decideGroupVisibility({ filtering, selectedSet, groupKey }) {
      if (!filtering) return true
      return selectedSet.has(groupKey)
    }

    /**
     * 计算「把 draggedId 拖到 targetId 的前/后」需要传给 workspace.insertBefore 的参数。
     * @returns {{ beforeId: string | undefined } | null} null 表示位置没有变化（无需调用 Host）
     */
    function computeInsertBefore(order, draggedId, targetId, place) {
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
    function workspaceLabel(workspace, fallback) {
      const title = typeof workspace?.title === 'string' ? workspace.title.trim() : ''
      return title || fallback
    }

    /**
     * 按关键字过滤工作区列表：空白分隔的每个关键词都需出现在显示名或路径中（忽略大小写）。
     * 查询为空时原样返回列表。
     */
    function filterWorkspaces(items, query, fallbackLabel = '') {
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
    function workspaceActivity(workspace, statuses, archivedIds) {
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
    const MODE_STORAGE_KEY = 'dsh-workspace-filter.mode.v1'

    function parseMode(raw) {
      return raw === 'single' ? 'single' : 'multi'
    }

    /**
     * 侧边栏会话标题文案：未选工作区（全部会话）→ allText；
     * 单选且已选 → 工作区名称；多选且已选 → multiText。
     */
    function resolveSectionTitle({ mode, selectedCount, workspaceTitle, allText, multiText }) {
      if (!selectedCount) return allText
      if (mode === 'single') return workspaceTitle
      return multiText
    }

    const React = require('react')
    const ReactDOM = require('react-dom')
    const ReactDOMClient = require('react-dom/client')
    const h = React.createElement
    const { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } = React
    const createPortal = ReactDOM.createPortal || ((node) => node)

    const NS = 'workspaceFilter'
    const DICT = {
      zh: {
        'button.label': '按工作区筛选会话',
        'button.labelSelected': '按工作区筛选会话，已选 {n} 个工作区',
        'panel.title': '按工作区筛选',
        'panel.all': '全部会话',
        'panel.allHint': '不选工作区，显示全部',
        'title.all': '全部会话',
        'title.multi': '多选会话',
        'mode.group': '工作区选择模式',
        'mode.single': '单选',
        'mode.multi': '多选',
        'panel.clear': '清除筛选',
        'panel.search': '搜索工作区…',
        'panel.noMatch': '没有匹配的工作区',
        'panel.selectedCount': '已选 {n} 个工作区 · 只显示它们的会话',
        'panel.selectedNone': '未筛选 · 显示全部会话',
        'panel.loading': '正在加载工作区…',
        'panel.empty': '还没有工作区',
        'panel.dragHandle': '调整工作区顺序',
        'panel.reorderFailed': '调整顺序失败：{msg}',
        'panel.sessions': '{n} 个会话',
        'status.running': '进行中',
        'status.completed': '已完成',
        'status.failed': '运行出错',
        'empty.text': '所选工作区在列表里没有会话',
        'empty.clear': '清除筛选',
        'defaultWorkspace': '默认工作区',
      },
      en: {
        'button.label': 'Filter sessions by workspace',
        'button.labelSelected': 'Filter sessions by workspace, {n} selected',
        'panel.title': 'Filter by workspace',
        'panel.all': 'All sessions',
        'panel.allHint': 'No workspace selected',
        'title.all': 'All sessions',
        'title.multi': 'Multiple sessions',
        'mode.group': 'Workspace selection mode',
        'mode.single': 'Single',
        'mode.multi': 'Multiple',
        'panel.clear': 'Clear filter',
        'panel.search': 'Search workspaces…',
        'panel.noMatch': 'No matching workspaces',
        'panel.selectedCount': '{n} workspace(s) selected · showing only their sessions',
        'panel.selectedNone': 'No filter · showing all sessions',
        'panel.loading': 'Loading workspaces…',
        'panel.empty': 'No workspaces yet',
        'panel.dragHandle': 'Reorder workspace',
        'panel.reorderFailed': 'Reorder failed: {msg}',
        'panel.sessions': '{n} sessions',
        'status.running': 'Running',
        'status.completed': 'Completed',
        'status.failed': 'Run failed',
        'empty.text': 'No sessions from the selected workspaces in this list',
        'empty.clear': 'Clear filter',
        'defaultWorkspace': 'Default workspace',
      },
    }

    const CSS = [
      '[data-slot="sidebar.workspaces"] [data-dsh-wsf-hidden="true"] { display: none !important; }',
      '[data-dsh-wsf-host] { display: inline-flex; align-items: center; flex: none; }',
      'button[data-wsf-button] { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: none; border-radius: var(--dsw-radius-sm, 6px); padding: 0; background: transparent; cursor: pointer; color: var(--dsw-alias-label-secondary); }',
      'button[data-wsf-button]:hover { background: var(--dsw-alias-interactive-bg-hover); }',
      'button[data-wsf-button]:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -2px; }',
      'button[data-wsf-button][data-wsf-filtering="true"] { color: var(--dsw-alias-state-business-primary); }',
      'button[data-wsf-button][data-wsf-filtering="true"]::after { content: ""; position: absolute; top: 4px; right: 4px; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-business-primary); pointer-events: none; }',
      '.dsh-wsf-panel { position: fixed; z-index: 1200; box-sizing: border-box; width: 300px; max-width: calc(100vw - 16px); display: flex; flex-direction: column; gap: 4px; padding: 10px 6px 8px; border: 0; border-radius: 12px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); --dsw-elevation-stroke-color: var(--dsw-alias-border-l1); box-shadow: var(--dsw-elevation-prominent); font: inherit; font-size: 13px; line-height: 1.4; text-align: left; }',
      '.dsh-wsf-panel:focus { outline: none; }',
      '.dsh-wsf-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 6px 0 8px; }',
      '.dsh-wsf-title { flex: 1; min-width: 0; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }',
      '.dsh-wsf-clear { flex: none; border: 0; background: transparent; color: var(--dsw-alias-link); cursor: pointer; font: inherit; font-size: 12px; padding: 2px 6px; border-radius: 6px; }',
      '.dsh-wsf-clear:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }',
      '.dsh-wsf-clear:disabled { opacity: 0.4; cursor: default; }',
      '.dsh-wsf-modebar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 8px 6px; }',
      '.dsh-wsf-modes { flex: none; display: inline-flex; gap: 2px; padding: 2px; border-radius: 8px; background: var(--dsw-alias-bg-layer-3); }',
      '.dsh-wsf-search { flex: 1; min-width: 0; height: 26px; box-sizing: border-box; padding: 0 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; outline: none; }',
      '.dsh-wsf-search::placeholder { color: var(--dsw-alias-label-tertiary); }',
      '.dsh-wsf-search:focus { border-color: var(--dsw-alias-state-business-primary); }',
      '.dsh-wsf-mode { border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 18px; padding: 2px 10px; border-radius: 6px; cursor: pointer; }',
      '.dsh-wsf-mode:hover { color: var(--dsw-alias-label-primary); }',
      '.dsh-wsf-mode[aria-pressed="true"] { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-weight: 600; }',
      '.dsh-wsf-mode:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -2px; }',
      '.dsh-wsf-list { display: flex; flex-direction: column; overflow-y: auto; max-height: min(50vh, 380px); padding: 0; margin: 0; }',
      '.dsh-wsf-item { display: flex; align-items: center; gap: 4px; flex: none; min-height: 34px; padding: 0 2px 0 6px; border-radius: 8px; }',
      '.dsh-wsf-item:hover { background: var(--dsw-alias-interactive-bg-hover); }',
      '.dsh-wsf-item[data-drop="before"] { box-shadow: inset 0 2px 0 var(--dsw-alias-state-business-primary); }',
      '.dsh-wsf-item[data-drop="after"] { box-shadow: inset 0 -2px 0 var(--dsw-alias-state-business-primary); }',
      '.dsh-wsf-item[data-dragging="true"] { opacity: 0.4; }',
      '.dsh-wsf-item label { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 7px 2px; cursor: pointer; }',
      '.dsh-wsf-check { flex: none; width: 14px; height: 14px; margin: 0; accent-color: var(--dsw-alias-state-business-primary); cursor: pointer; }',
      '.dsh-wsf-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); font-size: 13px; }',
      '.dsh-wsf-count { flex: none; color: var(--dsw-alias-label-tertiary); font-size: 11px; }',
      '.dsh-wsf-state { flex: none; display: inline-flex; align-items: center; gap: 2px; }',
      '.dsh-wsf-dot { position: relative; flex: none; display: inline-block; width: 10px; height: 10px; }',
      '.dsh-wsf-dot::after { content: ""; position: absolute; inset: 20%; border-radius: 50%; background: currentColor; }',
      '.dsh-wsf-dot[data-state="done"] { color: var(--dsw-alias-state-success-primary); }',
      '.dsh-wsf-dot[data-state="error"] { color: var(--dsw-alias-state-error-primary); }',
      '.dsh-wsf-spinner { flex: none; display: block; width: 14px; height: 14px; color: var(--dsw-alias-label-tertiary); animation: dsh-wsf-spin 1.5s linear infinite; }',
      '@keyframes dsh-wsf-spin { to { transform: rotate(360deg); } }',
      '@media (prefers-reduced-motion: reduce) { .dsh-wsf-spinner { animation: none; } }',
      '.dsh-wsf-handle { flex: none; width: 24px; height: 28px; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; color: var(--dsw-alias-label-tertiary); cursor: grab; }',
      '.dsh-wsf-handle:hover { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-interactive-bg-hover); }',
      '.dsh-wsf-handle:active { cursor: grabbing; }',
      '.dsh-wsf-handle:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -2px; }',
      '.dsh-wsf-sep { flex: none; height: 1px; margin: 4px 6px; background: var(--dsw-alias-border-l2); }',
      '.dsh-wsf-foot { padding: 2px 8px 0; color: var(--dsw-alias-label-tertiary); font-size: 11px; }',
      '.dsh-wsf-error { margin: 0 6px; padding: 4px 6px; border-radius: 6px; color: var(--dsw-alias-state-error-primary); font-size: 12px; }',
      '.dsh-wsf-loading { padding: 12px 8px; color: var(--dsw-alias-label-tertiary); font-size: 12px; }',
      '.dsh-wsf-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 18px 12px 10px; color: var(--dsw-alias-label-tertiary); font-size: 12px; text-align: center; }',
      '.dsh-wsf-empty button { border: 0; background: transparent; color: var(--dsw-alias-link); cursor: pointer; font: inherit; font-size: 12px; padding: 2px 8px; border-radius: 6px; }',
      '.dsh-wsf-empty button:hover { background: var(--dsw-alias-interactive-bg-hover); }',
    ].join('\n')

    const STYLE_ID = 'dsh-workspace-filter:style'
    const BUTTON_ATTR = 'data-wsf-button'
    const HIDDEN_ATTR = 'data-dsh-wsf-hidden'
    const EMPTY_ATTR = 'data-dsh-wsf-empty'
    const SLOT_ROOT = '[data-slot="sidebar.workspaces"]'

    /**
     * 运行版侧边栏工作区 header。DSH 0.2.2-rc.2 起带 data-sidebar-workspace-header；更早的 0.2.x
     * 没有这个属性，按标题 span 的父元素反查（0.2.0 起 header 都直接包着唯一的 sectionLabel）。
     */
    function findWorkspaceHeader() {
      const marked = document.querySelector('[data-sidebar-workspace-header]')
      if (marked) return marked
      const root = document.querySelector(SLOT_ROOT) || document
      const label = root.querySelector('span[class*="sectionLabel"]')
      return label ? label.parentElement : null
    }

    /** 运行版列表区域：新版本带 data-sidebar-list-area，旧版本只有哈希前缀的 listArea 类名。 */
    function findListArea() {
      const marked = document.querySelector('[data-sidebar-list-area]')
      if (marked) return marked
      const root = document.querySelector(SLOT_ROOT) || document
      return root.querySelector('[class*="listArea"]')
    }

    function fmt(template, params) {
      return String(template).replace(/\{(\w+)\}/g, (match, key) => (params && key in params ? String(params[key]) : match))
    }

    function safeGet(key) {
      try { return window.localStorage.getItem(key) } catch { return null }
    }

    function safeSet(key, value) {
      try { window.localStorage.setItem(key, value) } catch { /* 存储不可用时仅本次会话生效 */ }
    }

    /** 轻量诊断：把 apply/注册/渲染走到哪一步写进 localStorage，便于在页面里排查加载问题。 */
    const DIAG_KEY = 'dsh-workspace-filter.diag'
    function diag(step, detail) {
      try {
        const prev = JSON.parse(safeGet(DIAG_KEY) || '{}')
        const steps = Array.isArray(prev.steps) ? prev.steps : []
        steps.push(detail === undefined ? step : step + ': ' + String(detail).slice(0, 600))
        prev.steps = steps.slice(-40)
        prev.last = step
        prev.at = Date.now()
        safeSet(DIAG_KEY, JSON.stringify(prev))
      } catch { /* 诊断失败不影响功能 */ }
    }
    let renderEnterLogged = false
    let renderOkLogged = false

    /** 宿主没有会话状态服务时的共享空快照，保持引用稳定以满足 useSyncExternalStore。 */
    const EMPTY_STATUSES = new Map()

    /** 把一组带箭头函数方法的控制器对象暴露给 React 组件。 */
    function createController(ctx, t) {
      const workspaces = ctx.get('workspaces')
      const source = workspaces.list
      // 可选依赖：宿主会话状态表（运行中 / 未读完成）；拿不到时不显示状态，不影响筛选等其他功能。
      // DSH 0.4.0 起 Cordis 关联服务键改用冒号；旧点号键与 uiSession.sessionStatus 属性用于兼容旧版。
      let statusStore = null
      for (const name of ['uiSession:sessionStatus', 'uiSession.sessionStatus', 'uiSession']) {
        try {
          const service = ctx.get(name)
          const candidate = name === 'uiSession' ? service && service.sessionStatus : service
          if (candidate && typeof candidate.getSnapshot === 'function' && typeof candidate.subscribe === 'function') { statusStore = candidate; break }
        } catch { /* 旧版宿主没有会话状态服务时保持无状态 */ }
      }
      const listeners = new Set()
      let selected = new Set(parseSelection(safeGet(SELECTION_STORAGE_KEY)))
      let mode = parseMode(safeGet(MODE_STORAGE_KEY))
      let open = false
      let busy = false
      let error = null
      let scheduled = false
      let ensure = null
      let rafId = null
      let state = null
      let titleEl = null
      let titleOriginal = null
      let titleApplied = null
      let filterApplied = null

      function publish() {
        state = { open, selected: [...selected], mode, busy, error }
        for (const listener of listeners) {
          try { listener() } catch (err) { console.error('[dsh-workspace-filter] listener failed:', err) }
        }
      }

      /** 筛选恰好选中一个仍存在的工作区时（单选，或多选只勾了一个），新会话默认落在它里面；多选多个交给宿主决定。 */
      function newSessionWorkspace() {
        if (selected.size !== 1) return undefined
        const id = [...selected][0]
        const snapshot = source.getSnapshot()
        const items = Array.isArray(snapshot?.items) ? snapshot.items : []
        return items.some((workspace) => workspace.workspaceId === id) ? id : undefined
      }

      function applyFilter() {
        const snapshot = source.getSnapshot()
        const ready = snapshot?.phase === 'ready'
        const items = Array.isArray(snapshot?.items) ? snapshot.items : []
        const filtering = ready && selected.size > 0
        const ownerMap = buildOwnerMap(items)
        const root = document.querySelector(SLOT_ROOT) || document
        const rows = root.querySelectorAll('[data-row-key^="session:"]')
        let total = 0
        let visible = 0
        for (const row of rows) {
          const key = row.getAttribute('data-row-key') || ''
          if (!key.startsWith('session:')) continue
          total += 1
          const sessionId = key.slice('session:'.length)
          const show = decideRowVisibility({ filtering, selectedSet: selected, ownerMap, sessionId })
          const hiddenNow = row.getAttribute(HIDDEN_ATTR) === 'true'
          if (!show && !hiddenNow) row.setAttribute(HIDDEN_ATTR, 'true')
          else if (show && hiddenNow) row.removeAttribute(HIDDEN_ATTR)
          if (show) visible += 1
        }
        // 工作区分组行（按工作区 / 按工作区树）与「展开更多」行：有筛选时只保留所选工作区的分组；未分组等其他分组一并隐藏。
        for (const groupRow of root.querySelectorAll('[data-row-key^="workspace:"], [data-row-key^="overflow:"]')) {
          const key = groupRow.getAttribute('data-row-key') || ''
          const colon = key.indexOf(':')
          if (colon < 0) continue
          const prefix = key.slice(0, colon)
          if (prefix !== 'workspace' && prefix !== 'overflow') continue
          const show = decideGroupVisibility({ filtering, selectedSet: selected, groupKey: key.slice(colon + 1) })
          const hiddenNow = groupRow.getAttribute(HIDDEN_ATTR) === 'true'
          if (!show && !hiddenNow) groupRow.setAttribute(HIDDEN_ATTR, 'true')
          else if (show && hiddenNow) groupRow.removeAttribute(HIDDEN_ATTR)
        }
        syncEmptyHint(filtering && total > 0 && visible === 0)
        syncSectionTitle(items)
        if (filterApplied) filterApplied()
      }

      /** 找到侧边栏标题（宿主 span 的类名以 sectionLabel 结尾，带哈希前缀）。 */
      function findSectionTitle() {
        const header = findWorkspaceHeader()
        return header ? header.querySelector('span[class*="sectionLabel"]') : null
      }

      /**
       * 同步侧边栏标题：全部会话 →「全部会话」；单选选中 → 工作区名；多选选中 →「多选会话」。
       * React 重渲染会把标题改回宿主文案，这里记录宿主写回的文案，卸载时用它恢复。
       */
      function writeSectionTitle(el, text) {
        // 优先改现有文本节点的 nodeValue：直接换 textContent 会让 React 持有的旧文本节点脱离 DOM，之后它的更新全部失效。
        const node = el.firstChild
        if (node && node.nodeType === 3 && node === el.lastChild) node.nodeValue = text
        else el.textContent = text
      }

      function syncSectionTitle(items) {
        const el = findSectionTitle()
        if (!el) { titleEl = null; titleApplied = null; titleOriginal = null; return }
        const current = el.textContent
        if (el !== titleEl) {
          titleEl = el
          titleOriginal = current
          titleApplied = null
        } else if (current !== titleApplied) {
          titleOriginal = current
        }
        const single = mode === 'single'
        const picked = single && selected.size > 0
          ? items.find((workspace) => workspace.workspaceId === [...selected][0])
          : null
        const next = resolveSectionTitle({
          mode,
          selectedCount: selected.size,
          workspaceTitle: workspaceLabel(picked || {}, t('defaultWorkspace')),
          allText: t('title.all'),
          multiText: t('title.multi'),
        })
        if (current !== next) writeSectionTitle(el, next)
        titleApplied = next
      }

      function restoreSectionTitle() {
        if (titleEl && titleApplied !== null && titleEl.textContent === titleApplied) writeSectionTitle(titleEl, titleOriginal)
        titleEl = null
        titleApplied = null
        titleOriginal = null
      }

      function syncEmptyHint(show) {
        const existing = document.querySelectorAll('[' + EMPTY_ATTR + ']')
        if (!show) { for (const node of existing) node.remove(); return }
        const area = findListArea()
        if (!area) return
        if (existing.length === 1 && existing[0].parentElement === area) return
        for (const node of existing) node.remove()
        const box = document.createElement('div')
        box.className = 'dsh-wsf-empty'
        box.setAttribute(EMPTY_ATTR, '')
        const text = document.createElement('div')
        text.textContent = t('empty.text')
        const clear = document.createElement('button')
        clear.type = 'button'
        clear.textContent = t('empty.clear')
        clear.addEventListener('click', () => { commitSelection(new Set()) })
        box.append(text, clear)
        area.appendChild(box)
      }

      function scheduleApply() {
        if (scheduled) return
        scheduled = true
        const run = () => { scheduled = false; rafId = null; applyFilter(); if (ensure) ensure() }
        if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(run)
        else rafId = setTimeout(run, 16)
      }

      function commitSelection(next) {
        selected = next
        safeSet(SELECTION_STORAGE_KEY, serializeSelection([...selected]))
        error = null
        applyFilter()
        publish()
      }

      function onSnapshot() {
        const snapshot = source.getSnapshot()
        if (snapshot?.phase === 'ready' && Array.isArray(snapshot.items)) {
          const kept = pruneSelection([...selected], snapshot.items)
          if (kept.length !== selected.size) {
            selected = new Set(kept)
            safeSet(SELECTION_STORAGE_KEY, serializeSelection(kept))
            publish()
          }
        }
        applyFilter()
      }

      function onMutations() { scheduleApply() }

      function cleanupDom() {
        if (rafId !== null) {
          if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId)
          else clearTimeout(rafId)
          rafId = null
        }
        scheduled = false
        restoreSectionTitle()
        for (const node of document.querySelectorAll('[' + EMPTY_ATTR + ']')) node.remove()
        for (const row of document.querySelectorAll('[' + HIDDEN_ATTR + ']')) row.removeAttribute(HIDDEN_ATTR)
      }

      async function reorder(draggedId, targetId, place) {
        if (busy) return
        const snapshot = source.getSnapshot()
        const order = (snapshot?.items || []).map((workspace) => workspace.workspaceId)
        const request = computeInsertBefore(order, draggedId, targetId, place)
        if (request === null) return
        busy = true
        error = null
        publish()
        try {
          await workspaces.insertBefore(draggedId, request.beforeId)
        } catch (err) {
          error = String((err && err.message) || err)
        } finally {
          busy = false
          publish()
        }
      }

      const controller = {
        subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
        getState() { return state },
        getNewSessionWorkspace: newSessionWorkspace,
        subscribeWorkspaces(listener) { return source.subscribe(listener) },
        getWorkspacesSnapshot() { return source.getSnapshot() },
        /** 订阅宿主会话状态表；服务缺失时返回稳定的空表，不触发更新。 */
        subscribeStatuses(listener) {
          if (!statusStore) return () => {}
          try { return statusStore.subscribe(listener) } catch { return () => {} }
        },
        getStatusesSnapshot() {
          if (!statusStore) return EMPTY_STATUSES
          try { return statusStore.getSnapshot() || EMPTY_STATUSES } catch { return EMPTY_STATUSES }
        },
        toggle(workspaceId) {
          const next = new Set(selected)
          if (next.has(workspaceId)) next.delete(workspaceId)
          else next.add(workspaceId)
          commitSelection(next)
        },
        /** 单选模式：只保留被点选的工作区，选好后自动收起面板。 */
        select(workspaceId) { commitSelection(new Set([workspaceId])); if (open) { open = false; publish() } },
        /** 切换单选 / 多选；多选切到单选时保留已选中的第一个工作区。 */
        setMode(next) {
          const resolved = parseMode(next)
          if (resolved === mode) return
          mode = resolved
          safeSet(MODE_STORAGE_KEY, resolved)
          if (resolved === 'single' && selected.size > 1) {
            selected = new Set([[...selected][0]])
            safeSet(SELECTION_STORAGE_KEY, serializeSelection([...selected]))
          }
          error = null
          applyFilter()
          publish()
        },
        clear() { commitSelection(new Set()) },
        /** 点「全部会话」：清空筛选并自动收起面板。 */
        clearAndClose() { commitSelection(new Set()); if (open) { open = false; publish() } },
        openPanel() { if (!open) { open = true; publish() } },
        closePanel() { if (open) { open = false; publish() } },
        togglePanel() { open = !open; publish() },
        reorder,
        applyFilter,
        /** 每次筛选重算后通知；用于在新会话补丁被其它插件盖住时重新回到最外层。 */
        setFilterAppliedHook(hook) {
          filterApplied = typeof hook === 'function' ? hook : null
          return () => { if (filterApplied === hook) filterApplied = null }
        },
        attach(ensureMounted) {
          ensure = typeof ensureMounted === 'function' ? ensureMounted : null
          const unsubscribe = source.subscribe(onSnapshot)
          const observer = new MutationObserver(onMutations)
          observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-row-key'] })
          const initial = setTimeout(() => { applyFilter(); if (ensure) ensure() }, 0)
          return () => {
            ensure = null
            clearTimeout(initial)
            unsubscribe()
            observer.disconnect()
            cleanupDom()
          }
        },
      }
      publish()
      return controller
    }

    /**
     * 让「新会话」在筛选恰好命中唯一工作区时默认落在该工作区。
     * 宿主 uiWorkspace.startSession() 不传 workspaceId 时会选当前会话或最近会话的工作区；
     * 这里只补全这个缺省目标，显式指定的工作区（工作区行上的「新建会话」）与多选/未筛选状态保持原行为。
     * 其它插件（如 git-graph 的自动隔离）也会包装同一个 startSession，并会把无参请求先解析成当前会话
     * 工作区再带着显式 id 调用内层；因此补丁必须始终位于最外层，并在宿主通过 traceable Proxy 暴露服务时
     * 按真实实例判断当前入口。切换筛选、点击/按键前和安装后的首轮宏任务都会检查并重新包到外层。
     * @returns 卸载时还原宿主原方法的函数
     */
    function installNewSessionWorkspace(controller, ctx) {
      let service
      try { service = ctx.get('uiWorkspace') } catch { return () => {} }
      if (!service || typeof service.startSession !== 'function') return () => {}
      // Cordis 4 的 ctx.get 返回 traceable Proxy：读 startSession 会得到新的影子包装，且不等于补丁函数，
      // 无法用来判断补丁是否仍在外层。优先取底层真实实例；旧版 Cordis 没有该符号时退回服务对象本身。
      let target = service
      try {
        const real = service[Symbol.for('cordis.original')]
        if (real && typeof real === 'object') target = real
      } catch { /* 旧版 Cordis 无 traceable 包装，直接使用服务对象 */ }
      const own = Object.prototype.hasOwnProperty.call(target, 'startSession')
      const initial = target.startSession
      const originals = new WeakMap()
      let latest = null
      let active = true
      let timer = null

      function wrap(current) {
        const layer = function (workspaceId, options) {
          const wanted = active && workspaceId === undefined ? controller.getNewSessionWorkspace() : undefined
          return current.call(this, wanted === undefined ? workspaceId : wanted, options)
        }
        originals.set(layer, current)
        return layer
      }

      /** 其它插件晚于本插件包装 startSession 时，把本插件的目标解析重新包到它外层，同时保留对方的包装逻辑。 */
      function ensureOutermost() {
        if (!active) return
        let current
        try { current = target.startSession } catch { return }
        if (current === latest) return
        const next = wrap(current)
        try { target.startSession = next } catch { return }
        latest = next
      }

      ensureOutermost()
      const detachApplied = typeof controller.setFilterAppliedHook === 'function'
        ? controller.setFilterAppliedHook(ensureOutermost)
        : null
      const beforeAction = () => ensureOutermost()
      const win = typeof window !== 'undefined' ? window : null
      if (win && typeof win.addEventListener === 'function' && typeof win.removeEventListener === 'function') {
        win.addEventListener('pointerdown', beforeAction, true)
        win.addEventListener('keydown', beforeAction, true)
      }
      if (typeof setTimeout === 'function') {
        timer = setTimeout(() => { timer = null; ensureOutermost() }, 0)
      }

      return () => {
        active = false
        if (timer !== null && typeof clearTimeout === 'function') { clearTimeout(timer); timer = null }
        if (win && typeof win.removeEventListener === 'function') {
          win.removeEventListener('pointerdown', beforeAction, true)
          win.removeEventListener('keydown', beforeAction, true)
        }
        if (detachApplied) detachApplied()
        if (!latest) return
        try {
          if (target.startSession !== latest) return
          const previous = originals.get(latest)
          if (own || previous !== initial) target.startSession = previous
          else delete target.startSession
        } catch { /* 服务不可写时保持现状 */ }
      }
    }

    function GripIcon() {
      const dots = [[4, 3], [8, 3], [4, 8], [8, 8], [4, 13], [8, 13]]
      return h('svg', { width: 12, height: 16, viewBox: '0 0 12 16', fill: 'currentColor', 'aria-hidden': true },
        dots.map(([cx, cy]) => h('circle', { key: cx + '-' + cy, cx, cy, r: 1.15 })))
    }

    function FunnelIcon() {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M2.5 3.5h11l-4.3 5.1v3.9l-2.4 1V8.6L2.5 3.5Z', stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round', strokeLinecap: 'round' }))
    }

    /** 按钮 + 工作区筛选面板；面板 portal 到 body，避免被侧边栏 header 的 overflow 裁剪。 */
    function FilterControl({ filter, t }) {
      if (!renderEnterLogged) { renderEnterLogged = true; diag('render:enter') }
      const state = useSyncExternalStore(filter.subscribe, filter.getState, filter.getState)
      const wsSnapshot = useSyncExternalStore(filter.subscribeWorkspaces, filter.getWorkspacesSnapshot, filter.getWorkspacesSnapshot)
      const statusSnapshot = useSyncExternalStore(filter.subscribeStatuses, filter.getStatusesSnapshot, filter.getStatusesSnapshot)
      const buttonRef = useRef(null)
      const panelRef = useRef(null)
      const dragRef = useRef(null)
      const [pos, setPos] = useState(null)
      const [drag, setDrag] = useState(null)
      const [query, setQuery] = useState('')
      const items = Array.isArray(wsSnapshot?.items) ? wsSnapshot.items : []
      const phase = wsSnapshot?.phase
      const selectedCount = state.selected.length
      const single = state.mode === 'single'
      const selectedSet = new Set(state.selected)
      const archivedSet = new Set(Array.isArray(wsSnapshot?.archivedSessionIds) ? wsSnapshot.archivedSessionIds : [])
      const filteredItems = filterWorkspaces(items, query, t('defaultWorkspace'))
      const order = filteredItems.map((workspace) => workspace.workspaceId)

      useLayoutEffect(() => {
        if (!state.open) { setPos(null); return }
        const place = () => {
          const anchor = buttonRef.current
          if (!anchor) return
          const rect = anchor.getBoundingClientRect()
          const panel = panelRef.current
          const vw = window.innerWidth
          const vh = window.innerHeight
          const width = panel ? panel.offsetWidth : Math.min(300, vw - 16)
          const height = panel ? panel.offsetHeight : 0
          const left = Math.max(8, Math.min(rect.right - width, Math.max(8, vw - width - 8)))
          let top = rect.bottom + 6
          if (height > 0 && top + height > vh - 8) {
            const above = rect.top - 6 - height
            top = above >= 8 ? above : Math.max(8, vh - 8 - height)
          }
          const next = { left: Math.round(left), top: Math.round(top) }
          setPos((previous) => (previous && previous.left === next.left && previous.top === next.top ? previous : next))
        }
        place()
        const frame = requestAnimationFrame(place)
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        return () => {
          cancelAnimationFrame(frame)
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
        }
      }, [state.open, items.length, phase, query])

      useEffect(() => {
        if (!state.open) setQuery('')
      }, [state.open])

      useEffect(() => {
        if (!state.open) return undefined
        const onPointerDown = (event) => {
          const panel = panelRef.current
          const anchor = buttonRef.current
          if (panel && panel.contains(event.target)) return
          if (anchor && anchor.contains(event.target)) return
          filter.closePanel()
        }
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          filter.closePanel()
          if (buttonRef.current) buttonRef.current.focus()
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [state.open])

      const labelOf = (workspace) => workspaceLabel(workspace, t('defaultWorkspace'))

      const startDrag = (workspaceId) => (event) => {
        if (state.busy) { event.preventDefault(); return }
        dragRef.current = { id: workspaceId, overId: null, place: null }
        setDrag(dragRef.current)
        try {
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', workspaceId)
        } catch { /* 某些环境 dataTransfer 只读，落点仍按当前行计算 */ }
      }
      const endDrag = () => { dragRef.current = null; setDrag(null) }
      const overItem = (workspaceId) => (event) => {
        const active = dragRef.current
        if (!active || active.id === workspaceId || state.busy) return
        event.preventDefault()
        try { event.dataTransfer.dropEffect = 'move' } catch { /* 忽略 */ }
        const rect = event.currentTarget.getBoundingClientRect()
        const place = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
        if (active.overId !== workspaceId || active.place !== place) {
          dragRef.current = { ...active, overId: workspaceId, place }
          setDrag(dragRef.current)
        }
      }
      const leaveItem = (workspaceId) => (event) => {
        const active = dragRef.current
        if (!active || active.overId !== workspaceId) return
        if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) return
        dragRef.current = { ...active, overId: null, place: null }
        setDrag(dragRef.current)
      }
      const dropOnItem = (workspaceId) => (event) => {
        const active = dragRef.current
        if (!active) return
        event.preventDefault()
        const rect = event.currentTarget.getBoundingClientRect()
        const place = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
        const draggedId = active.id
        endDrag()
        if (draggedId !== workspaceId) filter.reorder(draggedId, workspaceId, place)
      }
      const onHandleKeyDown = (workspaceId) => (event) => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        const index = order.indexOf(workspaceId)
        if (index < 0 || state.busy) return
        if (event.key === 'ArrowUp' && index > 0) filter.reorder(workspaceId, order[index - 1], 'before')
        else if (event.key === 'ArrowDown' && index < order.length - 1) filter.reorder(workspaceId, order[index + 1], 'after')
      }

      const button = h('button', {
        ref: buttonRef,
        type: 'button',
        [BUTTON_ATTR]: '',
        'data-wsf-filtering': selectedCount > 0 ? 'true' : 'false',
        'aria-label': selectedCount > 0 ? fmt(t('button.labelSelected'), { n: selectedCount }) : t('button.label'),
        'aria-haspopup': 'dialog',
        'aria-expanded': state.open ? 'true' : 'false',
        title: selectedCount > 0 ? fmt(t('button.labelSelected'), { n: selectedCount }) : t('button.label'),
        onClick: () => filter.togglePanel(),
      }, h(FunnelIcon))

      const panel = state.open ? createPortal(h('div', {
        ref: panelRef,
        className: 'dsh-wsf-panel',
        role: 'dialog',
        'aria-label': t('panel.title'),
        tabIndex: -1,
        style: pos ? { left: pos.left + 'px', top: pos.top + 'px' } : { left: '8px', top: '8px', visibility: 'hidden' },
      },
        h('div', { className: 'dsh-wsf-head' },
          h('span', { className: 'dsh-wsf-title' }, t('panel.title')),
          h('button', {
            type: 'button',
            className: 'dsh-wsf-clear',
            disabled: selectedCount === 0,
            onClick: () => filter.clear(),
          }, t('panel.clear'))),
        h('div', { className: 'dsh-wsf-modebar' },
          h('div', { className: 'dsh-wsf-modes', role: 'group', 'aria-label': t('mode.group') },
            h('button', { type: 'button', className: 'dsh-wsf-mode', 'data-mode': 'single', 'aria-pressed': single ? 'true' : 'false', onClick: () => filter.setMode('single') }, t('mode.single')),
            h('button', { type: 'button', className: 'dsh-wsf-mode', 'data-mode': 'multi', 'aria-pressed': single ? 'false' : 'true', onClick: () => filter.setMode('multi') }, t('mode.multi'))),
          h('input', {
            type: 'search',
            className: 'dsh-wsf-search',
            value: query,
            placeholder: t('panel.search'),
            'aria-label': t('panel.search'),
            spellCheck: false,
            autoComplete: 'off',
            onChange: (event) => setQuery(event.target.value),
          })),
        h('div', { className: 'dsh-wsf-list', role: 'group', 'aria-label': t('panel.title') },
          h('div', { className: 'dsh-wsf-item' },
            h('label', null,
              h('input', {
                type: 'checkbox',
                className: 'dsh-wsf-check',
                checked: selectedCount === 0,
                onChange: () => filter.clearAndClose(),
              }),
              h('span', { className: 'dsh-wsf-name' }, t('panel.all')),
              h('span', { className: 'dsh-wsf-count' }, t('panel.allHint')))),
          items.length > 0 && h('div', { className: 'dsh-wsf-sep' }),
          phase !== 'ready' && items.length === 0 && h('div', { className: 'dsh-wsf-loading' }, t('panel.loading')),
          phase === 'ready' && items.length === 0 && h('div', { className: 'dsh-wsf-loading' }, t('panel.empty')),
          filteredItems.map((workspace) => {
            const id = workspace.workspaceId
            const label = labelOf(workspace)
            const count = Array.isArray(workspace.sessionIds) ? workspace.sessionIds.length : 0
            const isSelected = selectedSet.has(id)
            const activity = workspaceActivity(workspace, statusSnapshot, archivedSet)
            const stateLabels = []
            const stateMarks = []
            if (activity.running) {
              stateLabels.push(t('status.running'))
              stateMarks.push(h('svg', { key: 'running', className: 'dsh-wsf-spinner', viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
                h('circle', { cx: 12, cy: 12, r: 9, stroke: 'currentColor', strokeOpacity: 0.25, strokeWidth: 2 }),
                h('path', { d: 'M12 3a9 9 0 0 1 9 9', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' })))
            }
            if (activity.completed) {
              stateLabels.push(t('status.completed'))
              stateMarks.push(h('span', { key: 'done', className: 'dsh-wsf-dot', 'data-state': 'done' }))
            }
            if (activity.failed) {
              stateLabels.push(t('status.failed'))
              stateMarks.push(h('span', { key: 'error', className: 'dsh-wsf-dot', 'data-state': 'error' }))
            }
            const stateLabel = stateLabels.join(' · ')
            const active = drag && drag.id === id
            const drop = drag && drag.overId === id ? drag.place : undefined
            return h('div', {
              key: id,
              className: 'dsh-wsf-item',
              'data-workspace-id': id,
              'data-drop': drop,
              'data-dragging': active ? 'true' : undefined,
              onDragOver: overItem(id),
              onDragLeave: leaveItem(id),
              onDrop: dropOnItem(id),
            },
              h('label', null,
                h('input', {
                  type: 'checkbox',
                  className: 'dsh-wsf-check',
                  checked: isSelected,
                  onChange: () => (single ? filter.select(id) : filter.toggle(id)),
                }),
                h('span', { className: 'dsh-wsf-name', title: label }, label),
                stateLabel && h('span', { className: 'dsh-wsf-state', role: 'img', 'aria-label': stateLabel, title: stateLabel }, stateMarks),
                h('span', { className: 'dsh-wsf-count', title: fmt(t('panel.sessions'), { n: count }) }, String(count))),
              h('span', {
                className: 'dsh-wsf-handle',
                draggable: !state.busy,
                role: 'button',
                tabIndex: 0,
                'aria-label': t('panel.dragHandle') + '：' + label,
                title: t('panel.dragHandle'),
                onDragStart: startDrag(id),
                onDragEnd: endDrag,
                onKeyDown: onHandleKeyDown(id),
              }, h(GripIcon)))
          }),
          phase === 'ready' && items.length > 0 && filteredItems.length === 0 && h('div', { className: 'dsh-wsf-loading' }, t('panel.noMatch'))),
        h('div', { className: 'dsh-wsf-foot' },
          selectedCount > 0 ? fmt(t('panel.selectedCount'), { n: selectedCount }) : t('panel.selectedNone')),
        state.error && h('div', { className: 'dsh-wsf-error', role: 'alert' }, fmt(t('panel.reorderFailed'), { msg: state.error })),
      ), document.body) : null

      if (!renderOkLogged) { renderOkLogged = true; diag('render:ok') }
      return h(React.Fragment, null, button, panel)
    }

    /** 找到运行版侧边栏 header 的操作容器（宽模式才渲染「视图选项」按钮）。 */
    function findHeaderActions(header) {
      if (!header) return null
      const view = [...header.querySelectorAll('button')].find((b) => /视图选项|View options/i.test(b.getAttribute('aria-label') || ''))
      if (!view) return null
      let el = view
      while (el.parentElement && el.parentElement !== header) el = el.parentElement
      return el.parentElement === header ? el : null
    }

    /**
     * 把筛选按钮挂到运行版侧边栏 header（视图选项/新建按钮之后）。
     * DSH 的 ui-workspace 没有通用的 header.action 扩展槽（0.3.0-rc.3 之前也没有），所以直接挂载，
     * DOM 重建后由突变观察自动恢复。header 由 findWorkspaceHeader 兼容 0.2.0 起的各版本。
     */
    function createButtonMount(controller, t) {
      let host = null
      let root = null
      function unmount() {
        if (root) {
          try { root.unmount() } catch (err) { console.warn('[dsh-workspace-filter] unmount failed:', err) }
          root = null
        }
        if (host) { host.remove(); host = null }
      }
      function sync() {
        const header = findWorkspaceHeader()
        const container = header ? findHeaderActions(header) : null
        if (!container) { unmount(); return }
        if (host && host.parentElement === header && host.previousElementSibling === container) return
        unmount()
        host = document.createElement('span')
        host.setAttribute('data-dsh-wsf-host', '')
        container.insertAdjacentElement('afterend', host)
        root = ReactDOMClient.createRoot(host)
        root.render(h(FilterControl, { filter: controller, t }))
      }
      return { sync, unmount }
    }

    return {
      inject: ['workspaces', 'locale', 'uiWorkspace'],
      apply(ctx) {
        try {
          diag('apply:enter')
          ctx.effect(() => ctx.locale.register(NS, DICT), 'dsh-workspace-filter: dictionaries')
          diag('apply:locale')
          const t = ctx.locale.bind(NS)
          const controller = createController(ctx, t)
          diag('apply:controller')
          ctx.effect(() => installNewSessionWorkspace(controller, ctx), 'dsh-workspace-filter: new session workspace')
          ctx.effect(() => {
            document.getElementById(STYLE_ID)?.remove()
            const style = document.createElement('style')
            style.id = STYLE_ID
            style.textContent = CSS
            document.head.appendChild(style)
            return () => { style.remove() }
          }, 'dsh-workspace-filter: styles')
          diag('apply:styles')
          const mount = createButtonMount(controller, t)
          ctx.effect(() => {
            const detach = controller.attach(mount.sync)
            mount.sync()
            return () => { detach(); mount.unmount() }
          }, 'dsh-workspace-filter: list filter')
          diag('apply:done')
        } catch (err) {
          diag('apply:error', err && (err.stack || err))
          throw err
        }
      },
      __testables: { createController, createButtonMount, findHeaderActions, findWorkspaceHeader, findListArea, installNewSessionWorkspace, filterWorkspaces },
    }
  },
})
