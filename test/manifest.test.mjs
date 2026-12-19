import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

test('manifest：包名、入口、client 与引擎范围', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-workspace-filter')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.exports['./client'], './client.js')
  assert.equal(pkg.engines.dsh, '>=0.2.0-rc.1 <0.4.0-0')
  for (const file of ['index.js', 'client.js', 'cordis.patch.yml', 'locale/zh.json', 'locale/en.json', 'icon.svg']) {
    assert.equal(existsSync(join(root, file)), true, file + ' 应存在')
  }
})

test('locale 元数据包含标题与描述', () => {
  for (const locale of ['zh', 'en']) {
    const meta = JSON.parse(readFileSync(join(root, 'locale', locale + '.json'), 'utf8')).meta
    assert.equal(typeof meta.title, 'string')
    assert.ok(meta.title.length > 0)
    assert.ok(meta.description.length > 30)
  }
})

test('cordis.patch.yml 插入 workspace-filter 行并引用本包', () => {
  const text = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
  assert.match(text, /id:\s*workspace-filter/)
  assert.match(text, /name:\s*dsh-workspace-filter/)
})

test('client.js 注册模块并返回可用的插件对象', () => {
  const code = readFileSync(join(root, 'client.js'), 'utf8')
  let registration = null
  const sandbox = { window: { __ModuleLoader__: { load(reg) { registration = reg } } }, console }
  vm.runInNewContext(code, sandbox, { filename: 'client.js' })
  assert.ok(registration, '应调用 __ModuleLoader__.load')
  assert.equal(registration.id, 'dsh-workspace-filter')
  const reactStub = { createElement: () => null, useEffect() {}, useLayoutEffect() {}, useRef() {}, useState() {}, useSyncExternalStore() {} }
  const plugin = registration.factory((name) => (name === 'react' ? reactStub : name === 'react-dom' ? { createPortal: (node) => node } : {}))
  assert.ok(plugin.inject.includes('workspaces'))
  assert.ok(plugin.inject.includes('locale'))
  assert.ok(plugin.inject.includes('uiWorkspace'), 'uiWorkspace 必须声明为依赖，否则 apply 时 ctx.get 可能为 undefined')
  assert.equal(typeof plugin.apply, 'function')
})

test('client.js 包含核心标记与关键逻辑（构建产物已内联 logic）', () => {
  const code = readFileSync(join(root, 'client.js'), 'utf8')
  assert.ok(code.includes('data-sidebar-workspace-header'))
  assert.ok(code.includes('insertAdjacentElement'))
  assert.ok(code.includes('computeInsertBefore'))
  assert.ok(code.includes("data-row-key^=\"session:\""))
  assert.ok(code.includes('workspaceActivity'))
  assert.ok(code.includes('dsh-wsf-spinner'))
  assert.ok(!code.includes('/*__LOGIC__*/'))
})
