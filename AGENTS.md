# AGENTS.md — Vocab Collector 插件开发规范

**回复语言：全程中文。** 本文件是插件的唯一权威开发规范。任何 AI / 人修改此插件前，必须先读本文件。

## 项目简介

Obsidian 插件「Vocab Collector」：在任意笔记中选中英文单词/短语，右键「添加单词」直接写入设定词汇表文件的 Markdown 表格；同时内置本地收词口，接收 Manggo 生词本插件写入。无 AI、无弹窗。

- 选中收录：命令面板 `添加单词到词汇表` + 编辑器右键菜单 `添加单词`
- 手动添加：选中文本作为 `单词` 列写入，`音标`/`释义`/`笔记` 留空，`日期` 自动填当天
- Manggo 生词本：`POST http://127.0.0.1:28461/wordbook`，写入 `单词`/`音标`/`释义`，`笔记` 留空；Manggo 只传文本译文时，`autoPhonetic` 会查有道→Free Dictionary 补音标
- 飞书桥：`feishu-bridge/` 监听 `28462`，调用官方 `lark-cli` 写多维表格；按单词精确查重，存在只更新释义/音标，不动日期/笔记/分类
- 词汇表：5 列 `单词 | 音标 | 释义 | 笔记 | 日期`，首次写入自动迁移旧 2/4/5 列，去重键为单词归一化（小写/全半角/空格），支持覆盖或跳过、末尾追加或字母序
- 自动跳转：仅手动添加成功后跳转；Manggo 写入只弹 Notice
- 零运行时依赖；纯逻辑层 `logic.ts` / `manggo.ts` 可被 `node:test` 测试

## 规范同步（强制）

1. 新增约定/踩坑/教训 → 本次改动内同步写入本文件（与代码同提交，禁“先欠着”）
2. 发现文档与实现不一致 → 立即修正规范（以验证过的行为为准）
3. 改 README 功能/设置/验收清单 → 同步检查本文件
4. 新增规范本身也要遵守上述流程

## 位置与仓库

- 项目根目录：本目录（`plug-in/Obsidian/obsidian-vocab-collector`，博客主仓已通过 `/plug-in/` 忽略，不随博客提交）
- 独立 git 仓库（已创建，`http.proxy=http://127.0.0.1:7890`）
- GitHub 走 FlClash 代理；未开时推不上去，提醒用户开代理

## 命令

```bash
pnpm install      # pnpm 11 / Node 24；无 TTY 时加 --config.confirmModulesPurge=false
pnpm dev          # esbuild 监听，自动拷贝到 Obsidian 库
pnpm build        # typecheck + esbuild + 自动拷贝
pnpm test         # node:test 单测（改纯逻辑必跑）
pnpm typecheck    # 仅类型检查
pnpm pack:manggo  # 打包 Manggo 插件为 dist/*.mplugin
pnpm bridge:feishu # 启动飞书生词本收词桥（28462）
```

## 完成改动的强制流程

1. 改 `logic.ts` / `manggo.ts` / `bridge.ts` 纯逻辑 → 先在对应 `*.test.ts` 加测试（TDD），`pnpm test` 全绿
2. 跑 `pnpm build`，确认打印两个 `[copy-to-vault]`（博客 `src` 与 B 盘 Vault）
3. `git add` + `git commit`（`<type>(<scope>): <描述>`）+ `git push`
4. **必须提醒用户**：Obsidian `Ctrl+P → 重新加载应用` 新版本才生效；Manggo 插件需重新安装 `.mplugin`

## 核心行为红线

1. 写入必须通过 `vault.process`（未打开）或编辑器已打开时的原子写入，避免丢弃未保存正文
2. 表格首个匹配区为目标（`frontmatter ---` 之后首个 `|...|` + `|---|---|` 区），解析失败追加新表而非覆盖
3. 去重归一化：`trim+toLowerCase+全半角转换+多空格压一`，重复时按 `overwriteExisting` 决定跳过或覆盖
4. 方向：中文原文 + 英文译文时交换两列（英文进 `单词`，中文进 `释义`）；英文原文保持原方向
4. 迁移必须保留存量数据：旧 4 列日期保持在最后一列；旧 5 列例句原位成为笔记；迁移后行数不得减少
5. 覆盖已存在单词时，`entry.note` 为空必须保留原笔记
6. 收词口只绑 `127.0.0.1`；token 非空时必须校验 `Authorization: Bearer <token>`；请求体上限 256 KiB
7. 收词口写入不跳转、不抢焦点，只弹 Notice
8. 无 AI、无弹窗，选中即写入

## 架构约束

- 纯逻辑放 `logic.ts`（表格）、`manggo.ts`（Manggo 请求解析）与 `phonetic.ts`（音标查询）；`bridge.ts` 只管 `node:http`；`main.ts` 只做 Obsidian API 接线
- 网络请求必须走 Obsidian `requestUrl`（绕过 CORS），不要用渲染进程 `fetch`；`phonetic.ts` 通过注入的 `fetchJson` 保持可测
- 飞书桥是独立 Node 进程，不依赖 Obsidian；`lib/lark.mjs` 通过注入 `exec` 保持可测，CLI 入口默认 `%APPDATA%\npm\node_modules\@larksuite\cli\scripts\run.js`
- 飞书桥更新记录时只发释义/音标，禁止整行覆盖（会清掉用户手写的笔记、分类和首次收录日期）
- `allowImportingTsExtensions` 故 import 带 `.ts`
- 设置项统一走 `normalizeSettings()`：只覆盖合法字段，缺失字段保留默认值。**禁止** `Object.assign(DEFAULT_SETTINGS, cleaned)`——`cleaned` 里显式写的 `undefined` 会覆盖默认值（v1.1.0 踩过：旧 `data.json` 缺 `bridgePort` 导致端口变 `undefined`，收词口根本没监听 28461）
- `VAULT_PATHS` 在 `esbuild.config.mjs` 顶部；`node:http`/`node:net` 必须留在 `external`
- 右键菜单用 `workspace.on("editor-menu")` 注册
- Manggo 插件源码在 `manggo-plugin/`，只打包 `manggo.plugin.json` 与 `main.js`，测试文件不进包

## 已知边界

- `vault.process` 会重载编辑器，未保存正文可能丢失（官方行为，操作前提示保存）
- 插件已改为 `isDesktopOnly: true`；收词口依赖 Node `node:http`，移动端不可用
- 收词口只在 Obsidian 运行期间存在；Obsidian 未启动时 Manggo 会报网络错误
- 本环境无法运行 Obsidian 桌面端，动态行为需用户按 README 验收清单实测

## 交付物

- `main.js`（gitignore）+ `manifest.json` + `versions.json`，拷入 `src/.obsidian/plugins/vocab-collector/` 与 B 盘 Vault 同名目录
- `dist/manggo-obsidian-wordbook.mplugin`（gitignore），供 Manggo 安装
- README 同步维护：功能、设置、行为规则、验收清单
