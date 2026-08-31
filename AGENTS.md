# AGENTS.md — Vocab Collector 插件开发规范

**回复语言：全程中文。** 本文件是插件的唯一权威开发规范。任何 AI / 人修改此插件前，必须先读本文件。

## 项目简介

Obsidian 插件「Vocab Collector」：在任意笔记中选中英文单词/短语，一键收录到设定词汇表文件的 Markdown 表格，释义/音标/例句由 AI 自动填充，弹窗确认后写入。

- 选中收录：命令面板 `收录单词到词汇表` + 编辑器右键菜单 `📚 收录单词到词汇表`
- AI 翻译三级降级：`copilot`（复用本机 Copilot 插件 LLM，零配置）→ `custom`（自定义 OpenAI 兼容接口）→ `free`（免费词典兜底）；翻译失败仍可手填后写入
- 词汇表：5 列 `单词 | 音标 | 释义 | 例句 | 日期`，首次写入自动将旧 2 列空表头迁移，去重键为单词归一化（小写/全半角/空格），支持覆盖或跳过、末尾追加或字母序
- 弹窗确认：可编辑单词/音标/释义/例句/日期五字段，确认后写入
- 零运行时依赖；纯逻辑层 `logic.ts` + `translate.ts` 可被 `node:test` 测试

## 规范同步（强制）

1. 新增约定/踩坑/教训 → 本次改动内同步写入本文件（与代码同提交，禁“先欠着”）
2. 发现文档与实现不一致 → 立即修正规范（以验证过的行为为准）
3. 改 README 功能/设置/验收清单 → 同步检查本文件
4. 新增规范本身也要遵守上述流程

## 位置与仓库

- 项目根目录：本目录（`plug-in/Obsidian/obsidian-vocab-collector`，博客主仓已通过 `/plug-in/` 忽略，不随博客提交）
- 独立 git 仓库（待创建，参考 `obsidian-category-autofill` 的 `dumplingandcake` 远端与 `http.proxy=http://127.0.0.1:7890` 代理）
- GitHub 走 FlClash 代理；未开时推不上去，提醒用户开代理

## 命令

```bash
pnpm install      # pnpm 11 / Node 24；无 TTY 时加 --config.confirmModulesPurge=false
pnpm dev          # esbuild 监听，自动拷贝到 Obsidian 库
pnpm build        # typecheck + esbuild + 自动拷贝
pnpm test         # node:test 单测（改 logic.ts 必跑）
pnpm typecheck    # 仅类型检查
```

## 完成改动的强制流程

1. 改 `logic.ts` 纯逻辑 → 先在 `logic.test.ts` 加测试（TDD），`pnpm test` 全绿
2. 跑 `pnpm build`，确认 `[copy-to-vault] 已拷贝到 ...\src\.obsidian\plugins\vocab-collector`
3. `git add` + `git commit`（`<type>(<scope>): <描述>`）+ `git push`
4. **必须提醒用户**：Obsidian `Ctrl+P → 重新加载应用` 新版本才生效

## 核心行为红线

1. 写入必须通过 `vault.process`（未打开）或编辑器已打开时的原子写入，避免丢弃未保存正文
2. 表格首个匹配区为目标（`frontmatter ---` 之后首个 `|...|` + `|---|---|` 区），解析失败追加新表而非覆盖
3. 去重归一化：`trim+toLowerCase+全半角转换+多空格压一`，重复时按 `overwriteExisting` 决定跳过或更新
4. 旧 2 列/空表头自动迁移为 5 列，保持存量释义不丢
5. AI 失败不阻断收录，弹窗仍可手填

## 架构约束

- 纯逻辑放 `logic.ts`/`translate.ts`，`main.ts` 只做 Obsidian API 接线；`allowImportingTsExtensions` 故 import 带 `.ts`
- 设置项必带默认值 `Object.assign` 合并，老 `data.json` 自动迁移
- `VAULT_PATHS` 在 `esbuild.config.mjs` 顶部
- 右键菜单用 `workspace.on("editor-menu")` 注册

## 已知边界

- `vault.process` 会重载编辑器，未保存正文可能丢失（官方行为，操作前提示保存）
- 本环境无法运行 Obsidian 桌面端，动态行为需用户按 README 验收清单实测

## 交付物

- `main.js`（gitignore）+ `manifest.json` + `versions.json`，拷入 `src/.obsidian/plugins/vocab-collector/`
- README 同步维护：功能、设置、行为规则、验收清单
