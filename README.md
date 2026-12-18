# dsh-workspace-filter

DeepSeek Harness（DSH）侧边栏的「工作区筛选」插件：按工作区筛选会话（单列表、按工作区、按工作区树分组均生效），支持单选 / 多选两种选择模式；同时提供一份可拖动排序的工作区列表，顺序与内置「按工作区」分组保持同步。

## 效果（示例数据）

图中工作区与会话名称均为示例数据，不是任何真实工作区。

| 多选 · 单列表 | 单选 · 选中后自动收起 | 按工作区分组 · 只显示所选工作区 |
| --- | --- | --- |
| ![多选模式](docs/effect-multi.png) | ![单选模式](docs/effect-single.png) | ![按工作区分组过滤](docs/effect-group.png) |

## 功能

- **筛选按钮**：会话侧边栏标题栏（搜索、视图选项、新建按钮之后）新增漏斗图标按钮；有筛选时带小圆点，已选数量显示在悬停提示里。
- **选择模式开关**：面板顶部「选择模式」可切换 **单选 / 多选**。
  - 多选：可勾选多个工作区，列表只显示这些工作区的并集；点选后弹窗保持打开，可继续勾选。
  - 单选：点选一个工作区后立即生效并**自动收起弹窗**；再次打开点其他工作区即替换。
  - 多选切到单选时只保留已选中的第一个工作区；模式与已选集合分别保存在本机 localStorage（`dsh-workspace-filter.mode.v1`、`dsh-workspace-filter.selection.v1`）。
- **所有分组模式生效**：单列表 → 只显示所选工作区的会话；按工作区 → 只显示所选工作区的分组（其余分组与未分组隐藏）；按工作区树 → 同样按工作区过滤分组行与会话行。
- **显示全部**：不选任何工作区（点「全部会话」或「清除筛选」）恢复完整列表。
- **会话标题联动**：侧边栏会话标题随筛选状态变化——未选工作区（全部会话）显示「全部会话」；单选模式选中后显示该工作区名称（空标题回退「默认工作区」）；多选模式已选时显示「多选会话」。宿主重渲染改写标题后会自动重新接管，插件卸载时还原宿主文案。
- **顺序一致**：面板里的工作区顺序取自 Host 工作区快照（`workspaces.list`），与内置工作区选择器的顺序一致。
- **拖动排序并同步**：拖动每行右侧把手（或聚焦把手后按 ↑ / ↓）调整顺序，调用 Host 的 `workspaces.insertBefore`，内置「按工作区」分组顺序与工作区选择器一起变化（乐观更新 + Host 确认）。
- **状态持久化**：工作区被删除后自动剔除失效选项。
- **空结果提示**：筛选后没有任何会话时，列表位置给出提示和「清除筛选」按钮。

## 安装

1. 从 npm 安装：`dsh plugin --profile desktop add dsh-workspace-filter`（或在 DSH 插件管理页添加包名 `dsh-workspace-filter`）。
2. 从本地目录安装：插件管理页选「添加插件」指向本仓库目录（或 `git clone` 到本地），或 `dsh plugin --profile desktop add <本地目录或 tgz>`。
3. 安装后刷新页面（或重启桌面端）让客户端模块加载。

要求 DSH `^0.3.0-rc.3`（开发与验证基于 0.3.0-rc.3）。

## 实现与边界

- **按钮挂载**：运行版 DSH 0.3.0-rc.3 的 ui-workspace 没有可用的 header 扩展槽，因此插件把按钮 React 组件挂载到侧边栏标题栏 `[data-sidebar-workspace-header]` 的操作按钮（视图选项、新建）之后；面板通过 portal 渲染到 `body`，样式使用宿主 `--dsw-*` 主题变量（跟随明暗主题）。宿主重渲染后由 `MutationObserver` 自动恢复挂载；侧边栏折叠成窄轨（没有视图选项按钮）时不显示。
- **过滤实现**：DSH 0.3.0 的内置工作区浏览器没有「按工作区过滤」扩展点，因此采用低侵入的 DOM 标记：插件给不属于所选工作区的 `[data-row-key^="session:"]` 会话行，以及未选中的 `[data-row-key^="workspace:"]` 工作区分组行、`[data-row-key^="overflow:"]`「展开更多」行加 `data-dsh-wsf-hidden="true"`，再由插件样式 `display: none`。内置组件的状态不被改写；React 重新渲染行时由 `MutationObserver` 重新标记。
- **依赖契约**：内置侧边栏的 `[data-slot="sidebar.workspaces"]`、`[data-sidebar-workspace-header]` 及其标题 `span[class*="sectionLabel"]`、按钮的 `aria-label`（视图选项 / 添加工作区）、`[data-row-key="session:<id>"]`、`[data-row-key="workspace:<workspaceId>"]`、`[data-row-key="overflow:<workspaceId>"]`、`[data-sidebar-list-area]`。DSH 升级若改动这些结构，需要适配。标题通过修改现有文本节点的 `nodeValue` 写入（不替换文本节点），并在 `MutationObserver` 开启 `characterData` 监听后自动重新接管；别改成直接用 `textContent` 覆盖，否则 React 持有的旧文本节点会脱离 DOM，后续标题更新（如切换分组）会失效。
- 过滤不改变内置排序；分组内会话顺序由内置视图决定。
- 工作区顺序由 Host 持久化；`insertBefore` 的语义是「把工作区放到另一个工作区之前」，移动到末尾时不传锚点。
- **诊断**：加载与注册过程会记录到 localStorage 的 `dsh-workspace-filter.diag`（最近 40 步），按钮不出现时可先看这一项。

## 开发

```bash
node build.mjs   # 把 src/logic.js 内联进 src/client.js，生成 client.js
node --test      # 纯逻辑、清单/模块加载与接线冒烟测试（29 条）
```

- `src/logic.js`：不依赖 DOM 的纯逻辑（选择/模式解析、会话行与工作区分组行的可见性判定、拖拽落点 → insertBefore 参数）。
- `src/client.js`：客户端模板（按钮、面板、controller、DOM 过滤）；`client.js` 是构建产物，需要一起提交。
- `index.js` / `cordis.patch.yml`：Host 端的空壳与插入行。
- `locale/*.json`：插件管理页标题与说明。
- `docs/demo.html`：使用示例数据的静态演示页（`?scene=multi|single|group`），用于生成 `docs/effect-*.png`；不含任何真实工作区数据。

## 已知限制

- 侧边栏折叠为窄轨（或窄窗口下宿主不渲染视图选项按钮）时不显示筛选按钮。
- 插件改动的是内置列表的 DOM 显示属性，不是内置组件的数据源；如果 DSH 后续内置了同类过滤或改写了侧边栏 DOM，应优先适配或迁移到官方扩展点。
- 按工作区树：按每个工作区 id 过滤组行；若选中的是子工作区而未选中父工作区，父组标题会被隐藏，子组及其会话行按各自是否命中显示（可能缺少父级标题）。
- 未做多账户/多窗口实时同步（`storage` 事件未订阅）；刷新页面后以本地存储为准。
- 效果图是使用 `docs/demo.html` 示例数据绘制的示意图，用于展示界面与交互结果，不代表真实工作区数据。

## License

MIT © 2026 3wz
