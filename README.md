# dsh-workspace-filter

DeepSeek Harness（DSH）侧边栏的「工作区筛选」插件：在**单列表**分组下，一键只看某几个工作区的会话；同时提供一份可拖动排序的工作区列表，顺序与内置「按工作区」分组保持同步。

## 功能

- **筛选按钮**：会话侧边栏标题栏（搜索、视图选项、新建按钮之后）新增一个漏斗图标按钮；有筛选时图标下方带一个圆点，已选数量显示在悬停提示里。
- **工作区多选**：点开按钮弹出工作区列表，勾选即生效、可多选；列表里的数字是该工作区的会话数。
- **显示全部**：不选任何工作区（或点「全部会话」/「清除筛选」）即恢复完整单列表。
- **仅单列表生效**：在「按工作区」「按工作区树」分组下不过滤会话，避免隐藏未选中的工作区组。面板会提示当前不在单列表。
- **顺序一致**：面板里的工作区顺序直接取自 Host 的工作区快照（`workspaces.list`），与内置工作区选择器（切换到工作区）的顺序一致。
- **拖动排序并同步**：拖动每行右侧的把手调整顺序，落点调用 Host 的 `workspaces.insertBefore` 写入，所以内置「按工作区」分组顺序与工作区选择器会一起变化（乐观更新 + Host 确认）。也可聚焦把手后按 ↑ / ↓ 移动。
- **状态持久化**：选择保存在本机 localStorage（`dsh-workspace-filter.selection.v1`）；工作区被删除后会自动剔除失效选项。
- **空结果提示**：筛选后没有任何会话时，列表位置给出提示和「清除筛选」按钮。

## 安装

1. 从 npm 安装：`dsh plugin --profile desktop add dsh-workspace-filter`（或在 DSH 插件管理页添加包名 `dsh-workspace-filter`）。
2. 从本地目录安装：插件管理页选「添加插件」指向本仓库目录（或 `git clone` 到本地），或 `dsh plugin --profile desktop add <本地目录或 tgz>`。
3. 安装后刷新页面（或重启桌面端）让客户端模块加载。

要求 DSH `^0.3.0-rc.3`（开发与验证基于 0.3.0-rc.3）。

## 实现与边界

- **按钮挂载**：运行版 DSH 0.3.0-rc.3 的 ui-workspace 没有可用的 header 扩展槽，因此插件把按钮 React 组件挂载到侧边栏标题栏 `[data-sidebar-workspace-header]` 的操作按钮（视图选项、新建）之后；面板通过 portal 渲染到 `body`，样式使用宿主 `--dsw-*` 主题变量（跟随明暗主题）。宿主重渲染后由 `MutationObserver` 自动恢复挂载；侧边栏折叠成窄轨（没有视图选项按钮）时不显示。
- **会话过滤**：DSH 0.3.0 的内置工作区浏览器没有「按工作区过滤」扩展点，因此采用低侵入的 DOM 标记：插件给不属于所选工作区的 `[data-row-key^="session:"]` 行加 `data-dsh-wsf-hidden="true"`，再由插件样式 `display: none`。内置组件的状态不被改写；React 重新渲染行时由 `MutationObserver` 重新标记。
- **依赖契约**：内置侧边栏的 `[data-slot="sidebar.workspaces"]`、`[data-sidebar-workspace-header]`、按钮的 `aria-label`（视图选项 / 添加工作区）、`[data-row-key="session:<id>"]`、`[data-row-key^="workspace:"]`、`[data-sidebar-list-area]`，以及 localStorage 键前缀 `dsh.workspace.view.v5`（读取 `groupBy`）。DSH 升级若改动这些结构，需要适配。
- 过滤只作用于会话行；会话行由内置 `FlatList` / 搜索结果的渲染顺序决定，不改变内置排序。
- 工作区顺序由 Host 持久化；`insertBefore` 的语义是「把工作区放到另一个工作区之前」，移动到末尾时不传锚点。
- **诊断**：加载与注册过程会记录到 localStorage 的 `dsh-workspace-filter.diag`（最近 40 步），按钮不出现时可先看这一项。

## 开发

```bash
node build.mjs   # 把 src/logic.js 内联进 src/client.js，生成 client.js
node --test      # 纯逻辑、清单/模块加载与接线冒烟测试（23 条）
```

- `src/logic.js`：不依赖 DOM 的纯逻辑（选择解析/清理、可见性判定、单列表判定、拖拽落点 → insertBefore 参数）。
- `src/client.js`：客户端模板（按钮、面板、controller、DOM 过滤）；`client.js` 是构建产物，需要一起提交。
- `index.js` / `cordis.patch.yml`：Host 端的空壳与插入行。
- `locale/*.json`：插件管理页标题与说明。

## 已知限制

- 筛选在「按工作区」「按工作区树」分组下不生效（有意为之）。
- 侧边栏折叠为窄轨（或窄窗口下宿主不渲染视图选项按钮）时不显示筛选按钮。
- 插件改动的是内置列表的 DOM 显示属性，不是内置组件的数据源；如果 DSH 后续内置了同类过滤或改写了侧边栏 DOM，应优先适配或迁移到官方扩展点。
- 未做多账户/多窗口实时同步（`storage` 事件未订阅）；刷新页面后以本地存储为准。

## License

MIT © 2026 3wz
