// 端到端接线冒烟：用最小 DOM/浏览器桩加载构建后的 client.js，验证 apply() 注册槽位、
// controller 驱动 DOM 过滤、选择持久化与排序调用 Host 的 insertBefore 参数。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const code = readFileSync(join(root, 'client.js'), 'utf8')
const SLOT_ROOT = '[data-slot="sidebar.workspaces"]'

function fakeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(), className: '', attrs: new Map(), children: [], textContent: '', removed: false,
    parentElement: null,
    get previousElementSibling() {
      if (!this.parentElement) return null
      const siblings = this.parentElement.children
      const index = siblings.indexOf(this)
      return index > 0 ? siblings[index - 1] : null
    },
    setAttribute(k, v) { this.attrs.set(k, String(v)) },
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null },
    removeAttribute(k) { this.attrs.delete(k) },
    appendChild(child) { child.parentElement = this; this.children.push(child); return child },
    append(...nodes) { for (const node of nodes) this.appendChild(node) },
    addEventListener() {},
    focus() {},
    remove() { this.removed = true; if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((node) => node !== this) },
    insertAdjacentElement(position, node) {
      if (position !== 'afterend' || !this.parentElement) return null
      node.parentElement = this.parentElement
      const siblings = this.parentElement.children
      siblings.splice(siblings.indexOf(this) + 1, 0, node)
      return node
    },
  }
  return el
}

function sessionRow(id) {
  const el = fakeEl('div')
  el.setAttribute('data-row-key', 'session:' + id)
  return el
}

function createHarness({ groupBy = 'flat', sessionIds = ['s1', 's2', 's3', 's4', 'sX'], insertEach = true, attachController = true, mode = null, legacyDom = false, statusServiceKeys = ['uiSession:sessionStatus', 'uiSession.sessionStatus'] } = {}) {
  const storage = new Map()
  if (groupBy !== null) storage.set('dsh.workspace.view.v5', JSON.stringify({ groupBy }))
  if (mode !== null) storage.set('dsh-workspace-filter.mode.v1', mode)
  const baseItems = [
    { workspaceId: 'w1', title: '项目 A', sessionIds: ['s1', 's2'] },
    { workspaceId: 'w2', title: '', sessionIds: ['s3'] },
    { workspaceId: 'w3', title: '项目 C', sessionIds: ['s4'] },
  ]
  let snapshot = { phase: 'ready', state: 'idle', items: baseItems, archivedSessionIds: [], pinnedSessionIds: [], error: null }
  const snapshotListeners = new Set()
  const insertCalls = []
  const sessionStarts = []
  const uiWorkspace = {
    startSession(workspaceId, options) { sessionStarts.push([workspaceId, options]) },
  }
  const statusListeners = new Set()
  let statusSnapshot = new Map()
  const sessionStatus = {
    getSnapshot: () => statusSnapshot,
    subscribe(listener) { statusListeners.add(listener); return () => { statusListeners.delete(listener) } },
  }
  const workspaces = {
    list: {
      getSnapshot: () => snapshot,
      subscribe(fn) { snapshotListeners.add(fn); return () => snapshotListeners.delete(fn) },
    },
    async insertBefore(workspaceId, beforeWorkspaceId) {
      insertCalls.push(beforeWorkspaceId === undefined ? [workspaceId] : [workspaceId, beforeWorkspaceId])
      if (insertEach) {
        const order = snapshot.items.map((w) => w.workspaceId).filter((id) => id !== workspaceId)
        const at = beforeWorkspaceId === undefined ? order.length : order.indexOf(beforeWorkspaceId)
        const nextOrder = [...order.slice(0, at), workspaceId, ...order.slice(at)]
        const byId = new Map(snapshot.items.map((w) => [w.workspaceId, w]))
        snapshot = { ...snapshot, items: nextOrder.map((id) => byId.get(id)) }
        for (const fn of snapshotListeners) fn()
      }
    },
  }
  const rows = sessionIds.map(sessionRow)
  const wsRows = ['w1', 'w2', 'w3', 'ungrouped'].map((key) => { const el = fakeEl('div'); el.setAttribute('data-row-key', 'workspace:' + key); return el })
  const overflowRows = ['w1', 'w2', 'w3', 'ungrouped'].map((key) => { const el = fakeEl('button'); el.setAttribute('data-row-key', 'overflow:' + key); return el })
  const rootEl = {
    querySelectorAll(selector) {
      if (selector === '[data-row-key^="session:"]') return rows
      if (selector === '[data-row-key^="workspace:"], [data-row-key^="overflow:"]') return [...wsRows, ...overflowRows]
      return []
    },
    querySelector(selector) {
      if (!legacyDom) return null
      if (selector === 'span[class*="sectionLabel"]') return titleEl
      if (selector === '[class*="listArea"]') return area
      return null
    },
  }
  const area = fakeEl('div')
  area.className = 'bhn1Oq_listArea'
  const hints = []
  const styles = []
  const workspaceRow = fakeEl('div')
  const titleEl = fakeEl('span')
  titleEl.className = 'GAkraW_sectionLabel GAkraW_wide'
  titleEl.textContent = '会话'
  const headerEl = fakeEl('div')
  const optionsButton = fakeEl('button')
  optionsButton.setAttribute('aria-label', '视图选项')
  const actionsEl = fakeEl('div')
  actionsEl.className = 'bhn1Oq_headerActions'
  actionsEl.appendChild(optionsButton)
  headerEl.appendChild(titleEl)
  headerEl.appendChild(actionsEl)
  headerEl.querySelector = (selector) => (selector === 'span[class*="sectionLabel"]' ? titleEl : null)
  headerEl.querySelectorAll = (selector) => (selector === 'button' ? [optionsButton] : [])
  const document = {
    head: fakeEl('head'), body: fakeEl('body'),
    createElement: fakeEl,
    getElementById: () => null,
    addEventListener() {}, removeEventListener() {},
    querySelector(selector) {
      if (selector === SLOT_ROOT) return rootEl
      if (selector === '[data-sidebar-workspace-header]') return legacyDom ? null : headerEl
      if (selector === SLOT_ROOT + ' [data-row-key^="workspace:"]') return currentGroupBy() === 'flat' ? null : workspaceRow
      if (selector === '[data-sidebar-list-area]') return legacyDom ? null : area
      return null
    },
    querySelectorAll(selector) {
      if (selector === '[data-row-key^="session:"]') return rows
      if (selector === '[data-dsh-wsf-empty]') return area.children.filter((el) => el.getAttribute && el.getAttribute('data-dsh-wsf-empty') !== null && !el.removed)
      if (selector === '[data-dsh-wsf-hidden]') return [...rows, ...wsRows, ...overflowRows].filter((r) => r.getAttribute('data-dsh-wsf-hidden') === 'true')
      return []
    },
  }
  function currentGroupBy() {
    const raw = storage.get('dsh.workspace.view.v5')
    if (!raw) return null
    return JSON.parse(raw).groupBy ?? null
  }
  const origCreateElement = document.createElement
  document.createElement = (tag) => {
    const el = origCreateElement(tag)
    if (String(tag).toLowerCase() === 'style') { el.id = ''; el.textContent = ''; el.remove = () => {}; styles.push(el) }
    const origAppend = el.appendChild
    el.appendChild = (child) => { if (child.getAttribute && child.getAttribute('data-dsh-wsf-empty') !== null) hints.push(child); return origAppend.call(el, child) }
    return el
  }
  const localStorage = {
    get length() { return storage.size },
    key(i) { return [...storage.keys()][i] ?? null },
    getItem(k) { return storage.has(k) ? storage.get(k) : null },
    setItem(k, v) { storage.set(k, String(v)) },
  }
  const windowListeners = new Map()
  const window = {
    localStorage,
    addEventListener(type, fn) {
      const list = windowListeners.get(type) || []
      list.push(fn)
      windowListeners.set(type, list)
    },
    removeEventListener(type, fn) {
      const list = windowListeners.get(type)
      if (list) windowListeners.set(type, list.filter((entry) => entry !== fn))
    },
    dispatchEvent(type) {
      for (const fn of [...(windowListeners.get(type) || [])]) fn({ type })
    },
  }
  const observers = []
  class MutationObserver { constructor(cb) { this.cb = cb; observers.push(this) } observe() {} disconnect() {} }
  const sandbox = {
    window, document, MutationObserver, console,
    requestAnimationFrame(cb) { cb(); return 1 }, cancelAnimationFrame() {},
    setTimeout, clearTimeout,
  }
  let registration = null
  sandbox.window.__ModuleLoader__ = { load(reg) { registration = reg } }
  vm.runInNewContext(code, sandbox, { filename: 'client.js' })
  const reactStub = { createElement: () => null, Fragment: 'fragment', useEffect() {}, useLayoutEffect() {}, useRef() {}, useState() {}, useSyncExternalStore() {} }
  const plugin = registration.factory((name) => {
    if (name === 'react') return reactStub
    if (name === 'react-dom') return { createPortal: (node) => node }
    if (name === 'react-dom/client') return { createRoot: () => ({ render() {}, unmount() {} }) }
    return {}
  })
  const cleanups = []
  const ctx = {
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') cleanups.push(dispose) },
    locale: { register: () => () => {}, bind: () => (key) => key },
    get(name) {
      if (name === 'workspaces') return workspaces
      if (name === 'uiWorkspace') return uiWorkspace
      if (statusServiceKeys.includes(name)) return sessionStatus
      return undefined
    },
  }
  const filter = plugin.__testables.createController(ctx, (key) => key)
  if (attachController) cleanups.push(filter.attach())
  return {
    filter, storage, rows, wsRows, overflowRows, styles, area, hints, titleEl, snapshotListeners, insertCalls, plugin, ctx, cleanups, workspaces, uiWorkspace, sessionStarts,
    headerEl, actionsEl, optionsButton, window,
    sessionStatus, setStatuses(next) { statusSnapshot = next; for (const listener of [...statusListeners]) listener() },
    currentSnapshot: () => snapshot,
    setSnapshot(next) { snapshot = next; for (const fn of snapshotListeners) fn() },
    setGroupBy(mode) { storage.set('dsh.workspace.view.v5', JSON.stringify({ groupBy: mode })) },
    emptyHints() { return area.children.filter((el) => el.getAttribute && el.getAttribute('data-dsh-wsf-empty') !== null && !el.removed) },
    hiddenIds() { return rows.filter((r) => r.getAttribute('data-dsh-wsf-hidden') === 'true').map((r) => r.getAttribute('data-row-key').slice(8)) },
    visibleIds() { return rows.filter((r) => r.getAttribute('data-dsh-wsf-hidden') !== 'true').map((r) => r.getAttribute('data-row-key').slice(8)) },
    visibleGroupKeys() { return wsRows.filter((r) => r.getAttribute('data-dsh-wsf-hidden') !== 'true').map((r) => r.getAttribute('data-row-key').slice(10)) },
    visibleOverflowKeys() { return overflowRows.filter((r) => r.getAttribute('data-dsh-wsf-hidden') !== 'true').map((r) => r.getAttribute('data-row-key').slice(9)) },
    mountHosts() { return headerEl.children.filter((el) => el.getAttribute && el.getAttribute('data-dsh-wsf-host') !== null && !el.removed) },
  }
}

test('插件导出接口：inject、apply 与可测试入口', () => {
  const h = createHarness()
  assert.ok(Array.isArray(h.plugin.inject))
  assert.equal(h.plugin.inject.includes('workspaces'), true)
  assert.equal(h.plugin.inject.includes('locale'), true)
  assert.equal(h.plugin.inject.includes('uiWorkspace'), true, 'apply 里要读取 uiWorkspace，必须在依赖里等它就绪，否则 ctx.get 为 undefined 时补丁会静默失效')
  assert.equal(typeof h.plugin.apply, 'function')
  assert.equal(typeof h.plugin.__testables.createController, 'function')
  assert.equal(typeof h.plugin.__testables.createButtonMount, 'function')
  assert.equal(typeof h.plugin.__testables.findHeaderActions, 'function')
  assert.equal(typeof h.filter.toggle, 'function')
  assert.equal(h.filter.getState().selected.length, 0)
  assert.equal(h.filter.getState().mode, 'multi')
})

test('apply() 完成接线：注册样式与列表监听，并可全部清理', () => {
  const h = createHarness({ attachController: false })
  const effects = []
  const ctx = {
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') effects.push(dispose) },
    locale: { register: () => () => {}, bind: () => (key) => key },
    get(name) { return name === 'workspaces' ? h.workspaces : undefined },
  }
  assert.doesNotThrow(() => h.plugin.apply(ctx))
  assert.ok(effects.length >= 3)
  const css = h.styles.map((style) => style.textContent).join('\n')
  assert.match(css, /\[data-slot="sidebar\.workspaces"\] \[data-dsh-wsf-hidden="true"\] \{ display: none !important; \}/)
  for (const dispose of effects.reverse()) assert.doesNotThrow(dispose)
})

test('多选只显示所选工作区的会话，未归属会话隐藏；清空恢复全部', () => {
  const h = createHarness()
  h.filter.applyFilter()
  assert.deepEqual(h.visibleIds(), ['s1', 's2', 's3', 's4', 'sX'])
  h.filter.toggle('w1')
  assert.deepEqual(h.visibleIds(), ['s1', 's2'])
  assert.deepEqual(h.hiddenIds(), ['s3', 's4', 'sX'])
  h.filter.toggle('w3')
  assert.deepEqual(h.visibleIds(), ['s1', 's2', 's4'])
  assert.equal(h.filter.getState().selected.length, 2)
  assert.equal(h.storage.get('dsh-workspace-filter.selection.v1'), JSON.stringify(['w1', 'w3']))
  h.filter.toggle('w1')
  assert.deepEqual(h.visibleIds(), ['s4'])
  h.filter.clear()
  assert.deepEqual(h.visibleIds(), ['s1', 's2', 's3', 's4', 'sX'])
  assert.equal(h.filter.getState().selected.length, 0)
})

test('按工作区分组同样过滤：只显示所选工作区的会话行与工作区组行，未分组隐藏；清空恢复', () => {
  const h = createHarness({ groupBy: 'workspace' })
  h.filter.applyFilter()
  assert.deepEqual(h.visibleGroupKeys(), ['w1', 'w2', 'w3', 'ungrouped'])
  assert.deepEqual(h.visibleOverflowKeys(), ['w1', 'w2', 'w3', 'ungrouped'])
  h.filter.toggle('w1')
  assert.deepEqual(h.visibleIds(), ['s1', 's2'])
  assert.deepEqual(h.visibleGroupKeys(), ['w1'])
  assert.deepEqual(h.visibleOverflowKeys(), ['w1'])
  h.filter.toggle('w3')
  assert.deepEqual(h.visibleIds(), ['s1', 's2', 's4'])
  assert.deepEqual(h.visibleGroupKeys(), ['w1', 'w3'])
  assert.deepEqual(h.visibleOverflowKeys(), ['w1', 'w3'])
  h.filter.setMode('single')
  assert.deepEqual(h.visibleIds(), ['s1', 's2'])
  assert.deepEqual(h.visibleGroupKeys(), ['w1'])
  assert.deepEqual(h.visibleOverflowKeys(), ['w1'])
  h.filter.clear()
  assert.deepEqual(h.visibleIds(), ['s1', 's2', 's3', 's4', 'sX'])
  assert.deepEqual(h.visibleGroupKeys(), ['w1', 'w2', 'w3', 'ungrouped'])
  assert.deepEqual(h.visibleOverflowKeys(), ['w1', 'w2', 'w3', 'ungrouped'])
})

test('拖拽落点调用 workspaces.insertBefore，可移到末尾和任意位置', async () => {
  const h = createHarness()
  await h.filter.reorder('w1', 'w3', 'after')
  assert.deepEqual(h.insertCalls.at(-1), ['w1'])
  assert.deepEqual(h.currentSnapshot().items.map((w) => w.workspaceId), ['w2', 'w3', 'w1'])
  await h.filter.reorder('w1', 'w2', 'before')
  assert.deepEqual(h.insertCalls.at(-1), ['w1', 'w2'])
  assert.deepEqual(h.currentSnapshot().items.map((w) => w.workspaceId), ['w1', 'w2', 'w3'])
  await h.filter.reorder('w1', 'w2', 'before')
  assert.equal(h.insertCalls.length, 2, '位置没变时不应再调用 Host')
})

test('insertBefore 失败时记录错误并清除 busy 状态', async () => {
  const h = createHarness()
  h.workspaces.insertBefore = async () => { throw new Error('boom') }
  await h.filter.reorder('w1', 'w3', 'after')
  assert.equal(h.filter.getState().busy, false)
  assert.match(h.filter.getState().error, /boom/)
  assert.equal(h.hiddenIds().length, 0)
})

test('筛选后无可见会话时插入空提示，清空后移除', () => {
  const h = createHarness({ sessionIds: ['s3'] })
  h.filter.toggle('w1')
  assert.deepEqual(h.visibleIds(), [])
  assert.equal(h.emptyHints().length, 1)
  h.filter.clear()
  assert.deepEqual(h.visibleIds(), ['s3'])
  assert.equal(h.emptyHints().length, 0)
})

test('工作区被删除后自动剔除失效的选择', () => {
  const h = createHarness()
  h.filter.toggle('w1')
  h.filter.toggle('w3')
  assert.equal(h.filter.getState().selected.length, 2)
  h.setSnapshot({ ...h.currentSnapshot(), items: h.currentSnapshot().items.filter((w) => w.workspaceId !== 'w3') })
  assert.deepEqual(Array.from(h.filter.getState().selected), ['w1'])
  assert.equal(h.storage.get('dsh-workspace-filter.selection.v1'), JSON.stringify(['w1']))
})

test('切换单选/多选：多选切单选保留第一个已选项，单选 select 替换选择，模式持久化', () => {
  const h = createHarness()
  assert.equal(h.filter.getState().mode, 'multi')
  h.filter.toggle('w1')
  h.filter.toggle('w3')
  assert.deepEqual(h.visibleIds(), ['s1', 's2', 's4'])
  h.filter.setMode('single')
  assert.equal(h.filter.getState().mode, 'single')
  assert.deepEqual(Array.from(h.filter.getState().selected), ['w1'])
  assert.deepEqual(h.visibleIds(), ['s1', 's2'])
  assert.equal(h.storage.get('dsh-workspace-filter.mode.v1'), 'single')
  assert.equal(h.storage.get('dsh-workspace-filter.selection.v1'), JSON.stringify(['w1']))
  h.filter.select('w3')
  assert.deepEqual(Array.from(h.filter.getState().selected), ['w3'])
  assert.deepEqual(h.visibleIds(), ['s4'])
  h.filter.select('w2')
  assert.deepEqual(Array.from(h.filter.getState().selected), ['w2'])
  assert.deepEqual(h.visibleIds(), ['s3'])
  h.filter.setMode('multi')
  assert.equal(h.filter.getState().mode, 'multi')
  assert.equal(h.storage.get('dsh-workspace-filter.mode.v1'), 'multi')
  h.filter.toggle('w1')
  assert.deepEqual(Array.from(h.filter.getState().selected), ['w2', 'w1'])
  assert.deepEqual(h.visibleIds(), ['s1', 's2', 's3'])
})

test('单选模式：选中工作区后面板自动收起；多选不收起；可重新打开', () => {
  const h = createHarness({ mode: 'single' })
  assert.equal(h.filter.getState().mode, 'single')
  h.filter.openPanel()
  assert.equal(h.filter.getState().open, true)
  h.filter.select('w1')
  assert.deepEqual(h.visibleIds(), ['s1', 's2'])
  assert.equal(h.filter.getState().open, false)
  h.filter.openPanel()
  assert.equal(h.filter.getState().open, true)
  assert.deepEqual(Array.from(h.filter.getState().selected), ['w1'])
  h.filter.select('w2')
  assert.equal(h.filter.getState().open, false)
  assert.deepEqual(h.visibleIds(), ['s3'])
  h.filter.setMode('multi')
  h.filter.openPanel()
  h.filter.toggle('w1')
  assert.equal(h.filter.getState().open, true)
  assert.deepEqual(Array.from(h.filter.getState().selected), ['w2', 'w1'])
  h.filter.clear()
  assert.equal(h.filter.getState().selected.length, 0)
  assert.deepEqual(h.visibleIds(), ['s1', 's2', 's3', 's4', 'sX'])
})

test('effect cleanup 恢复被隐藏的行', () => {
  const h = createHarness()
  h.filter.toggle('w1')
  assert.deepEqual(h.hiddenIds(), ['s3', 's4', 'sX'])
  for (const dispose of h.cleanups.reverse()) dispose()
  assert.deepEqual(h.hiddenIds(), [])
})

test('侧边栏标题随筛选状态变化：全部会话 / 单选工作区名 / 多选会话', () => {
  const h = createHarness()
  h.filter.applyFilter()
  assert.equal(h.titleEl.textContent, 'title.all')
  h.filter.toggle('w1')
  assert.equal(h.titleEl.textContent, 'title.multi')
  h.filter.toggle('w3')
  assert.equal(h.titleEl.textContent, 'title.multi')
  h.filter.clear()
  assert.equal(h.titleEl.textContent, 'title.all')
  h.filter.setMode('single')
  h.filter.select('w1')
  assert.equal(h.titleEl.textContent, '项目 A')
  h.filter.select('w2')
  assert.equal(h.titleEl.textContent, 'defaultWorkspace')
  h.filter.clear()
  assert.equal(h.titleEl.textContent, 'title.all')
  h.filter.setMode('multi')
  h.filter.toggle('w1')
  assert.equal(h.titleEl.textContent, 'title.multi')
})

test('宿主重渲染改写标题后会被重新接管，卸载时还原宿主文案', () => {
  const h = createHarness()
  h.filter.applyFilter()
  h.filter.toggle('w1')
  assert.equal(h.titleEl.textContent, 'title.multi')
  h.titleEl.textContent = '工作区'
  h.filter.applyFilter()
  assert.equal(h.titleEl.textContent, 'title.multi')
  h.filter.clear()
  for (const dispose of h.cleanups) dispose()
  assert.equal(h.titleEl.textContent, '工作区')
})

test('单选筛选后，无参的新会话请求默认落在所选工作区；显式传入的目标不被覆盖', () => {
  const h = createHarness({ mode: 'single' })
  const restore = h.plugin.__testables.installNewSessionWorkspace(h.filter, h.ctx)
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), [undefined, undefined], '未筛选时保持宿主默认')
  h.filter.select('w1')
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), ['w1', undefined])
  h.uiWorkspace.startSession('w2', { prompt: '你好' })
  assert.deepEqual(h.sessionStarts.at(-1), ['w2', { prompt: '你好' }])
  h.filter.select('w3')
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), ['w3', undefined])
  restore()
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), [undefined, undefined], '还原后不再补全')
})

test('多选多个、清空筛选或所选工作区失效时，新会话保持宿主默认目标', () => {
  const h = createHarness()
  const restore = h.plugin.__testables.installNewSessionWorkspace(h.filter, h.ctx)
  h.filter.toggle('w1')
  h.filter.toggle('w3')
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), [undefined, undefined], '多选没有唯一目标')
  h.filter.setMode('single')
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), ['w1', undefined], '切到单选保留第一个已选项')
  h.filter.clear()
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), [undefined, undefined])
  h.filter.select('w2')
  h.setSnapshot({ ...h.currentSnapshot(), items: h.currentSnapshot().items.filter((w) => w.workspaceId !== 'w2') })
  assert.equal(h.filter.getState().selected.length, 0)
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), [undefined, undefined])
  restore()
})

test('多选模式只勾一个工作区时，新会话也落在这个唯一目标；多选多个时仍交给宿主', () => {
  const h = createHarness()
  const restore = h.plugin.__testables.installNewSessionWorkspace(h.filter, h.ctx)
  h.filter.toggle('w1')
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), ['w1', undefined], '多选筛选只有唯一目标时不需要猜')
  h.filter.toggle('w3')
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), [undefined, undefined], '多选多个目标时交回宿主决定')
  h.filter.toggle('w1')
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), ['w3', undefined])
  restore()
})

test('apply() 安装新会话工作区覆盖，卸载时还原宿主 startSession', () => {
  const h = createHarness({ attachController: false })
  const effects = []
  const ctx = {
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') effects.push(dispose) },
    locale: { register: () => () => {}, bind: () => (key) => key },
    get(name) {
      if (name === 'workspaces') return h.workspaces
      if (name === 'uiWorkspace') return h.uiWorkspace
      return undefined
    },
  }
  const original = h.uiWorkspace.startSession
  assert.doesNotThrow(() => h.plugin.apply(ctx))
  assert.notEqual(h.uiWorkspace.startSession, original)
  for (const dispose of effects.reverse()) assert.doesNotThrow(dispose)
  assert.equal(h.uiWorkspace.startSession, original)
})

test('后装的 startSession 包装（如 git-graph 自动隔离）无法绕过筛选目标', () => {
  const h = createHarness({ mode: 'single' })
  const restore = h.plugin.__testables.installNewSessionWorkspace(h.filter, h.ctx)
  const inner = h.uiWorkspace.startSession
  // 模拟另一个插件在本插件之后包装 startSession，并把无参默认解析成当前会话工作区 w2
  h.uiWorkspace.startSession = function (workspaceId, options) {
    return inner.call(this, workspaceId ?? 'w2', options)
  }
  h.filter.select('w1')
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), ['w1', undefined], '切换筛选后无参新会话仍应先经过本插件的目标解析')
  h.uiWorkspace.startSession('w2', { prompt: '你好' })
  assert.deepEqual(h.sessionStarts.at(-1), ['w2', { prompt: '你好' }], '显式传入的目标不被覆盖')
  restore()
})

test('后装包装在点击前由捕获事件重新包到外层，并有首轮宏任务兜底', async () => {
  const h = createHarness()
  h.filter.toggle('w1')
  const restore = h.plugin.__testables.installNewSessionWorkspace(h.filter, h.ctx)
  const inner = h.uiWorkspace.startSession
  h.uiWorkspace.startSession = function (workspaceId, options) {
    return inner.call(this, workspaceId ?? 'w2', options)
  }
  h.window.dispatchEvent('pointerdown')
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), ['w1', undefined], '点击前的捕获监听先把补丁包回最外层')
  const again = h.uiWorkspace.startSession
  h.uiWorkspace.startSession = function (workspaceId, options) {
    return again.call(this, workspaceId ?? 'w2', options)
  }
  await new Promise((resolve) => setTimeout(resolve, 0))
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), ['w1', undefined], '安装后的首轮宏任务会再次包到最外层')
  restore()
})

test('Cordis traceable 代理下按真实实例判断最外层，经代理写入的后装包装同样被重包', () => {
  const h = createHarness()
  h.filter.toggle('w1')
  const target = h.uiWorkspace
  const get = h.ctx.get.bind(h.ctx)
  const proxy = new Proxy(target, {
    get(t, prop, receiver) {
      if (prop === Symbol.for('cordis.original')) return t
      const value = Reflect.get(t, prop, receiver)
      if (prop === 'startSession' && typeof value === 'function') {
        return function (...args) { return value.apply(receiver, args) }
      }
      return value
    },
  })
  h.ctx.get = (name) => (name === 'uiWorkspace' ? proxy : get(name))
  const restore = h.plugin.__testables.installNewSessionWorkspace(h.filter, h.ctx)
  proxy.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), ['w1', undefined], '代理读取返回包装函数时，补丁调用仍应生效')
  const inner = proxy.startSession
  proxy.startSession = function (workspaceId, options) {
    return inner.call(this, workspaceId ?? 'w2', options)
  }
  proxy.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), ['w2', undefined], '后装包装抢到外层时确实会先显式解析默认工作区')
  h.window.dispatchEvent('pointerdown')
  proxy.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), ['w1', undefined], '重新包外层后恢复到筛选目标')
  restore()
})

test('卸载时保留后装包装，已失效的补丁层只透传', () => {
  const h = createHarness()
  const restore = h.plugin.__testables.installNewSessionWorkspace(h.filter, h.ctx)
  const inner = h.uiWorkspace.startSession
  const foreign = function (workspaceId, options) {
    return inner.call(this, workspaceId ?? 'w2', options)
  }
  h.uiWorkspace.startSession = foreign
  h.window.dispatchEvent('pointerdown')
  restore()
  assert.equal(h.uiWorkspace.startSession, foreign, '后装包装保持最外层')
  h.uiWorkspace.startSession = inner
  h.filter.toggle('w1')
  h.uiWorkspace.startSession()
  assert.deepEqual(h.sessionStarts.at(-1), [undefined, undefined], '卸载后的旧补丁层不再补全目标')
})

test('点「全部会话」：清空筛选并自动收起面板（单选/多选一致）；右上角清除筛选不收起', () => {
  const h = createHarness()
  h.filter.openPanel()
  h.filter.toggle('w1')
  h.filter.toggle('w3')
  assert.deepEqual(h.visibleIds(), ['s1', 's2', 's4'])
  assert.equal(h.filter.getState().open, true)
  h.filter.clearAndClose()
  assert.equal(h.filter.getState().open, false)
  assert.equal(h.filter.getState().selected.length, 0)
  assert.deepEqual(h.visibleIds(), ['s1', 's2', 's3', 's4', 'sX'])
  assert.equal(h.storage.get('dsh-workspace-filter.selection.v1'), '[]')
  h.filter.openPanel()
  h.filter.setMode('single')
  h.filter.select('w1')
  assert.equal(h.filter.getState().open, false)
  h.filter.openPanel()
  h.filter.clearAndClose()
  assert.equal(h.filter.getState().open, false)
  assert.equal(h.filter.getState().selected.length, 0)
  assert.deepEqual(h.visibleIds(), ['s1', 's2', 's3', 's4', 'sX'])
  h.filter.openPanel()
  h.filter.setMode('multi')
  h.filter.toggle('w1')
  h.filter.clear()
  assert.equal(h.filter.getState().open, true, '右上角「清除筛选」保持面板打开')
  assert.equal(h.filter.getState().selected.length, 0)
})

test('控制器订阅宿主会话状态表：快照更新会通知订阅者，取消后停止；服务缺失时返回稳定空表', () => {
  const h = createHarness()
  assert.equal(h.filter.getStatusesSnapshot().size, 0)
  let calls = 0
  const off = h.filter.subscribeStatuses(() => { calls += 1 })
  h.setStatuses(new Map([['s1', { running: true, completionUnread: false, completionFailed: false }]]))
  assert.equal(calls, 1)
  assert.equal(h.filter.getStatusesSnapshot().get('s1').running, true)
  off()
  h.setStatuses(new Map())
  assert.equal(calls, 1)
  assert.equal(h.filter.getStatusesSnapshot().size, 0)
  const plainCtx = { get: (name) => (name === 'workspaces' ? h.workspaces : undefined) }
  const offline = h.plugin.__testables.createController(plainCtx, (key) => key)
  assert.equal(offline.getStatusesSnapshot().size, 0)
  assert.equal(offline.getStatusesSnapshot(), offline.getStatusesSnapshot(), '空表引用保持稳定')
  let fired = false
  const noop = offline.subscribeStatuses(() => { fired = true })
  assert.equal(typeof noop, 'function')
  noop()
  assert.equal(fired, false)
})

test('DSH 0.4.0 改用新关联服务键 uiSession:sessionStatus 时仍能读取状态', () => {
  const h = createHarness({ statusServiceKeys: ['uiSession:sessionStatus'] })
  h.setStatuses(new Map([['s1', { running: true, completionUnread: false, completionFailed: false }]]))
  assert.equal(h.filter.getStatusesSnapshot().get('s1').running, true)
})

test('旧版只有 uiSession.sessionStatus 关联服务键时仍能读取状态', () => {
  const h = createHarness({ statusServiceKeys: ['uiSession.sessionStatus'] })
  h.setStatuses(new Map([['s1', { running: false, completionUnread: true, completionFailed: false }]]))
  assert.equal(h.filter.getStatusesSnapshot().get('s1').completionUnread, true)
})

test('旧版 0.2.x 没有 data-sidebar-* 标记时：按 sectionLabel / listArea 类名定位，可改标题、显示空提示并挂载按钮', () => {
  const h = createHarness({ legacyDom: true, sessionIds: ['s3'] })
  h.filter.applyFilter()
  assert.equal(h.titleEl.textContent, 'title.all', '旧版标题应能通过 sectionLabel 找到并同步')

  h.filter.toggle('w1')
  assert.equal(h.titleEl.textContent, 'title.multi')
  assert.equal(h.emptyHints().length, 1, '旧版 listArea 应能通过类名找到并插入空提示')
  assert.equal(h.emptyHints()[0].parentElement, h.area)

  const mount = h.plugin.__testables.createButtonMount(h.filter, (key) => key)
  mount.sync()
  assert.equal(h.mountHosts().length, 1, '旧版 header 应能挂载按钮宿主节点')
  assert.equal(h.mountHosts()[0].parentElement, h.headerEl)
  assert.equal(h.mountHosts()[0].previousElementSibling, h.actionsEl)
  mount.sync()
  assert.equal(h.mountHosts().length, 1, '重复 sync 不应重复挂载')
  mount.unmount()
  assert.equal(h.mountHosts().length, 0)
})

test('新版 0.2.2-rc.2+：优先使用 data-sidebar-workspace-header / data-sidebar-list-area 标记', () => {
  const h = createHarness()
  assert.equal(h.plugin.__testables.findWorkspaceHeader(), h.headerEl)
  assert.equal(h.plugin.__testables.findListArea(), h.area)
  h.filter.applyFilter()
  assert.equal(h.titleEl.textContent, 'title.all')
  const mount = h.plugin.__testables.createButtonMount(h.filter, (key) => key)
  mount.sync()
  assert.equal(h.mountHosts().length, 1)
  assert.equal(h.mountHosts()[0].previousElementSibling, h.actionsEl)
  mount.unmount()
  assert.equal(h.mountHosts().length, 0)
})
