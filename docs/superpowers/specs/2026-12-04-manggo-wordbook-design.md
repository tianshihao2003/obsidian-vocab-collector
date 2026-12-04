# Manggo 生词本 → Obsidian 词汇表 设计稿

日期：2026-12-04
状态：已确认（2026-12-04，笔记列留空）

## 意图

在 Manggo（桌面划词翻译/OCR）里查完词，一键把词条写进本机 Obsidian 的词汇表，
复用 vocab-collector 现有的表格、去重、写入前备份与行数保护逻辑。

## 为什么走本地 HTTP

Manggo 插件跑在 moejs 沙箱里，fs 只能访问插件自己的 `/package` 与 `/data`，
写不了 Vault 任意路径；生词本服务也拿不到 `desktop.openURI`。所以必须由 Obsidian
一侧开一个只监听 `127.0.0.1` 的 HTTP 收词口，Manggo 插件 POST 过来。

## 方案（已选 C）

```
Manggo 生词本服务 ──POST JSON──> 127.0.0.1:28461/wordbook
                                      │
                               vocab-collector 内置 HTTP 服务
                                      │
                               upsertTable() → 目标 md
```

- 选 C：复用现有插件与词表，不引入第三方插件、不常驻额外进程。
- 不选 A（Local REST API）：要多装第三方插件、配 API Key。
- 不选 B（独立小服务）：多一个常驻进程，且和现有插件重复。

## 表格结构改为 5 列

`单词 | 音标 | 释义 | 笔记 | 日期`

- `entry.note` 新增字段；右键手动添加时笔记留空
- 老 4 列 `单词|音标|释义|日期` → 首次写入自动迁成 5 列，在日期前插入空「笔记」列
- 老 5 列 `单词|音标|释义|例句|日期` → 第 4 列原位保留，改名为「笔记」（不再丢例句）
- 老 2 列 → `单词 | 空 | 释义 | 空 | 空`
- 覆盖已存在单词时，**保留原有笔记**（Manggo 不带笔记时不清空手写内容）
- 迁移与行数守卫继续生效：迁完行数不得减少

> 已确认：Manggo 写入时「笔记」列留空，由团长手写；覆盖已存在单词时保留原笔记。

## Obsidian 侧（vocab-collector）

1. 新增设置：
   - `bridgeEnabled`（默认 true）：启用本地收词口
   - `bridgePort`（默认 28461）
   - `bridgeToken`（默认空；非空时要求 `Authorization: Bearer <token>`）
2. `onload` 启动 `node:http` 服务，只绑定 `127.0.0.1`；`onunload` 关闭。
3. `POST /wordbook`，JSON body 上限 256 KiB：
   - 校验 Content-Type、token
   - 纯逻辑 `parseWordbookPayload()` 放独立的 `manggo.ts`，单测覆盖
   - 映射：`word = sourceText`；`phonetic = translationResult.dictionary.pronunciations[0].phonetic`（无则空）；
     `meaning = translatedText`（换行压成「；」）；`note = ""`（留空由团长手写）；`date = 今天`
   - 调用重构后的 `addEntry(entry, targetFile)`（`addWordToTable` 保留为包装）
   - HTTP 写入**不跳转、不抢焦点**，只弹 Notice
   - 返回 `{ success, message }`：新增/覆盖/已存在分别给不同 message；已存在按 `success: true` 返回
4. `manifest.json` 改 `isDesktopOnly: true`（依赖 Node http）。

## Manggo 侧

源码放本仓库 `manggo-plugin/` 子目录（两个文件，无需构建）：

- `manggo.plugin.json`：`kind: "wordbook"`，配置 `endpoint`（默认 `http://127.0.0.1:28461/wordbook`）、
  `token`（password，`secret: true`，可空）
- `main.js`：`add(request, { config, utils })` POST JSON，非 2xx 抛错，成功返回服务端 message
- 打包成 `dist/manggo-obsidian-wordbook.mplugin`（zip 根目录放两个文件）

## 明确不做

- 不新增独立生词本文件，仍写设置里的 `targetFile`
- 不做 Obsidian → Manggo 反查、复习、朗读
- 不处理移动端（插件改为桌面限定）

## 交付与验证

1. `logic.test.ts` 先加映射/鉴权测试，`pnpm test` 全绿
2. `pnpm typecheck` + `pnpm build`
3. 把 `main.js`/`manifest.json` 拷到 `B:\Obsidian Vault Collection\Obsidian Vault content\.obsidian\plugins\vocab-collector`
   （`VAULT_PATHS` 增加 B 盘 Vault 路径）
4. 打包 `.mplugin`，团长在 Manggo 插件管理安装
5. README、AGENTS.md 同步；插件仓库 commit + push
6. 验收：Manggo 查词 → 添加到生词本 → Obsidian 词汇表出现该行（音标/释义齐全）；重复词不重复写；Obsidian 未启动时 Manggo 报错可读
