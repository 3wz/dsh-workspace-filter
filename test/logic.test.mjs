import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildOwnerMap, computeInsertBefore, decideGroupVisibility, decideRowVisibility,
  parseMode, parseSelection, pruneSelection, resolveSectionTitle, serializeSelection, workspaceLabel,
} from '../src/logic.js'

const items = [
  { workspaceId: 'w1', sessionIds: ['s1', 's2'] },
  { workspaceId: 'w2', sessionIds: ['s3'] },
  { workspaceId: 'w3', sessionIds: [] },
]

test('parseSelection 容忍非法输入并去重保序', () => {
  assert.deepEqual(parseSelection(null), [])
  assert.deepEqual(parseSelection('not json'), [])
  assert.deepEqual(parseSelection('{"a":1}'), [])
  assert.deepEqual(parseSelection('["w2", "w1", "w2", "", 3, null]'), ['w2', 'w1'])
  assert.equal(serializeSelection(['w2', 'w1', 'w2']), '["w2","w1"]')
})

test('pruneSelection 只保留仍存在的工作区', () => {
  assert.deepEqual(pruneSelection(['w1', 'gone'], items), ['w1'])
  assert.deepEqual(pruneSelection([], items), [])
})

test('buildOwnerMap 把每个会话映射到所属工作区', () => {
  const map = buildOwnerMap(items)
  assert.equal(map.get('s1'), 'w1')
  assert.equal(map.get('s3'), 'w2')
  assert.equal(map.has('unknown'), false)
})

test('decideRowVisibility：未筛选时全部可见', () => {
  const ownerMap = buildOwnerMap(items)
  const selectedSet = new Set(['w2'])
  assert.equal(decideRowVisibility({ filtering: false, selectedSet, ownerMap, sessionId: 's1' }), true)
})

test('decideRowVisibility：筛选按所选工作区并集显示，未归属会话隐藏（所有分组模式共用）', () => {
  const ownerMap = buildOwnerMap(items)
  const single = new Set(['w2'])
  assert.equal(decideRowVisibility({ filtering: true, selectedSet: single, ownerMap, sessionId: 's1' }), false)
  assert.equal(decideRowVisibility({ filtering: true, selectedSet: single, ownerMap, sessionId: 's3' }), true)
  assert.equal(decideRowVisibility({ filtering: true, selectedSet: single, ownerMap, sessionId: 'ungrouped' }), false)
  const multi = new Set(['w1', 'w2'])
  assert.equal(decideRowVisibility({ filtering: true, selectedSet: multi, ownerMap, sessionId: 's1' }), true)
  assert.equal(decideRowVisibility({ filtering: true, selectedSet: multi, ownerMap, sessionId: 's3' }), true)
})

test('decideGroupVisibility：有筛选时只显示所选工作区的分组，未分组组隐藏', () => {
  const selectedSet = new Set(['w2'])
  assert.equal(decideGroupVisibility({ filtering: false, selectedSet, groupKey: 'w1' }), true)
  assert.equal(decideGroupVisibility({ filtering: true, selectedSet, groupKey: 'w2' }), true)
  assert.equal(decideGroupVisibility({ filtering: true, selectedSet, groupKey: 'w1' }), false)
  assert.equal(decideGroupVisibility({ filtering: true, selectedSet, groupKey: 'ungrouped' }), false)
})

test('computeInsertBefore：拖到上方/下方/末尾/无变化/非法目标', () => {
  const order = ['A', 'B', 'C']
  // 拖 A 到 B 之后 → 插到 C 之前
  assert.deepEqual(computeInsertBefore(order, 'A', 'B', 'after'), { beforeId: 'C' })
  // 拖 A 到 B 之前 → 位置没变
  assert.equal(computeInsertBefore(order, 'A', 'B', 'before'), null)
  // 拖 C 到 A 之前
  assert.deepEqual(computeInsertBefore(order, 'C', 'A', 'before'), { beforeId: 'A' })
  // 拖 A 到 C 之后 → 追加到末尾（无 beforeId）
  const tail = computeInsertBefore(order, 'A', 'C', 'after')
  assert.equal(tail !== null, true)
  assert.equal(tail.beforeId, undefined)
  // 拖 C 到 A 之后 → 插到 B 之前
  assert.deepEqual(computeInsertBefore(order, 'C', 'A', 'after'), { beforeId: 'B' })
  // 拖 B 到 C 之后 → 追加到末尾
  const last = computeInsertBefore(order, 'B', 'C', 'after')
  assert.equal(last.beforeId, undefined)
  // 拖 A 到 C 之前 → 结果 [B, A, C]：在剩余列表里插到 C 之前
  assert.deepEqual(computeInsertBefore(order, 'A', 'C', 'before'), { beforeId: 'C' })
  // 自己拖自己 / 未知 id
  assert.equal(computeInsertBefore(order, 'A', 'A', 'before'), null)
  assert.equal(computeInsertBefore(order, 'A', 'X', 'before'), null)
  assert.equal(computeInsertBefore(order, 'X', 'A', 'before'), null)
})

test('computeInsertBefore：结果应用到 insertBefore 后与拖拽预期一致', () => {
  const apply = (order, dragged, target, place) => {
    const req = computeInsertBefore(order, dragged, target, place)
    if (req === null) return order
    const without = order.filter((id) => id !== dragged)
    const at = req.beforeId === undefined ? without.length : without.indexOf(req.beforeId)
    return [...without.slice(0, at), dragged, ...without.slice(at)]
  }
  const base = ['A', 'B', 'C', 'D']
  assert.deepEqual(apply(base, 'A', 'C', 'after'), ['B', 'C', 'A', 'D'])
  assert.deepEqual(apply(base, 'D', 'B', 'before'), ['A', 'D', 'B', 'C'])
  assert.deepEqual(apply(base, 'B', 'D', 'after'), ['A', 'C', 'D', 'B'])
  assert.deepEqual(apply(base, 'C', 'A', 'before'), ['C', 'A', 'B', 'D'])
  assert.deepEqual(apply(base, 'A', 'A', 'after'), base)
})

test('parseMode：只有 single 是单选，其余一律回退多选', () => {
  assert.equal(parseMode('single'), 'single')
  assert.equal(parseMode('multi'), 'multi')
  assert.equal(parseMode(null), 'multi')
  assert.equal(parseMode(undefined), 'multi')
  assert.equal(parseMode('bogus'), 'multi')
})

test('workspaceLabel：空标题回退默认名', () => {
  assert.equal(workspaceLabel({ title: ' 项目A ' }, '默认工作区'), '项目A')
  assert.equal(workspaceLabel({ title: '' }, '默认工作区'), '默认工作区')
  assert.equal(workspaceLabel({}, '默认工作区'), '默认工作区')
  assert.equal(workspaceLabel(null, '默认工作区'), '默认工作区')
})

test('resolveSectionTitle：全部会话 / 单选工作区名 / 多选会话', () => {
  const texts = { allText: '全部会话', multiText: '多选会话', workspaceTitle: '项目A' }
  assert.equal(resolveSectionTitle({ mode: 'single', selectedCount: 0, ...texts }), '全部会话')
  assert.equal(resolveSectionTitle({ mode: 'multi', selectedCount: 0, ...texts }), '全部会话')
  assert.equal(resolveSectionTitle({ mode: 'single', selectedCount: 1, ...texts }), '项目A')
  assert.equal(resolveSectionTitle({ mode: 'multi', selectedCount: 1, ...texts }), '多选会话')
  assert.equal(resolveSectionTitle({ mode: 'multi', selectedCount: 2, ...texts }), '多选会话')
})
