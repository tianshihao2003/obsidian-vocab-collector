# Manggo 生词本 → Obsidian 词汇表 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Manggo 查词后一键写入本机 Obsidian 词汇表，词表升级为 5 列并把本地收词口内置进 vocab-collector。

**Architecture:** vocab-collector 插件在 `127.0.0.1` 上开一个只收 POST 的 HTTP 口，Manggo 生词本插件把 `WordbookRequest` POST 过来；Obsidian 侧复用现有 `upsertTable` 完成去重、备份、行数守卫后写 md。

**Tech Stack:** TypeScript + Obsidian API + Node `node:http`（插件侧）；纯 ESM JavaScript（Manggo moejs 插件）；`node:test` 单测；esbuild 打包。

**Spec:** `docs/superpowers/specs/2026-12-04-manggo-wordbook-design.md`

## Global Constraints

- 词表固定 5 列：`单词 | 音标 | 释义 | 笔记 | 日期`。
- Manggo 写入时 `笔记` 列恒为空；覆盖已有单词时保留原笔记。
- 收词口只绑定 `127.0.0.1`，默认端口 `28461`；token 为空表示不鉴权。
- 请求体上限 256 KiB；单词原文归一后最多 120 字符。
- 插件零运行时依赖；不得引入 express 等框架。
- 插件改为 `isDesktopOnly: true`（依赖 Node 内置模块）。
- 不改动目标文件里的 frontmatter 与表格以外正文。
- 所有改动遵循仓库 `AGENTS.md`：先测后改、构建后同步 README/AGENTS、commit + push。

## Review Focus

1. **老 4 列表迁移**：日期不能被当成笔记、也不能丢；首行写入后表头必须是 5 列 — Task 1 测试覆盖。
2. **覆盖时笔记丢失**：Manggo 不带笔记覆盖已有词，手写笔记必须保留 — Task 1 测试覆盖。
3. **本地口无鉴权**：token 为空时任何本机进程都能写；token 非空时缺/错 token 必须 401 — Task 3 测试覆盖。
4. **异常请求打挂插件**：超大 body、非 JSON、非法 JSON、非 POST 都必须返回 4xx 且不影响后续请求 — Task 3 测试覆盖。
5. **Obsidian 未启动/端口被占**：Manggo 侧要拿到可读错误，插件侧启动失败要提示端口而不是静默 — Task 3 的端口占用测试、Task 5 的非 2xx 测试、Task 4 的 Notice 接线覆盖。
6. **词典音标缺失**：词典结果无 `pronunciations` 时音标为空字符串，不能让整次写入失败 — Task 2 测试覆盖。

---

### Task 1: 词表升级为 5 列并迁移旧数据

**Files:**
- Modify: `logic.ts:4-6, 105, 125-149, 162-167`
- Modify: `settings.ts:17-22`（`VocabEntry` 增加 `note`）
- Modify: `logic.test.ts`（所有 entry 字面量补 `note: ""`，所有行断言改 5 列，新增迁移用例）
- Modify: `main.ts:110`（手动添加的 entry 补 `note: ""`，仅此一行，接线在 Task 4）

**Interfaces:**
- Produces:
  - `VocabEntry` = `{ word: string; phonetic: string; meaning: string; note: string; date: string }`
  - `CANONICAL_HEADER = ["单词","音标","释义","笔记","日期"]`
  - `upsertTable(content, entry, options)` 行为：无表创建 5 列表；旧 2/4/5 列自动迁移；覆盖重复词时 `entry.note` 为空则保留原笔记。

- [ ] **Step 1: 写失败测试**

在 `logic.test.ts` 新增：

```ts
it("旧 4 列迁移为 5 列并保留日期", () => {
	const content = ["| 单词 | 音标 | 释义 | 日期 |", "| --- | --- | --- | --- |", "| Server | /s/ | 服务器 | 2026-08-30 |"].join("\n");
	const r = upsertTable(content, { word: "Hi", phonetic: "", meaning: "嗨", note: "", date: "2026-12-04" }, { overwrite: false, sortAlphabetically: false });
	assert.ok(r.content.includes(CANONICAL_HEADER_LINE));
	assert.ok(r.content.includes("| Server | /s/ | 服务器 |  | 2026-08-30 |"));
});

it("旧 5 列（例句）迁移到笔记列", () => {
	const content = ["| 单词 | 音标 | 释义 | 例句 | 日期 |", "| --- | --- | --- | --- | --- |", "| Server | /s/ | 服务器 | hello example | 2026-08-30 |"].join("\n");
	const r = upsertTable(content, { word: "Hi", phonetic: "", meaning: "嗨", note: "", date: "2026-12-04" }, { overwrite: false, sortAlphabetically: false });
	assert.ok(r.content.includes("| Server | /s/ | 服务器 | hello example | 2026-08-30 |"));
});

it("覆盖时保留手写笔记", () => {
	const content = [CANONICAL_HEADER_LINE, CANONICAL_SEPARATOR, "| Server | /s/ | 服务器 | 手写笔记 | 2026-08-30 |"].join("\n");
	const r = upsertTable(content, { word: "Server", phonetic: "/new/", meaning: "新释义", note: "", date: "2026-12-04" }, { overwrite: true, sortAlphabetically: false });
	assert.equal(r.result, "updated");
	assert.ok(r.content.includes("手写笔记"));
	assert.ok(r.content.includes("新释义"));
});

it("覆盖时非空 note 覆盖旧笔记", () => {
	const content = [CANONICAL_HEADER_LINE, CANONICAL_SEPARATOR, "| Server | /s/ | 服务器 | 旧笔记 | 2026-08-30 |"].join("\n");
	const r = upsertTable(content, { word: "Server", phonetic: "", meaning: "服务器", note: "新笔记", date: "2026-12-04" }, { overwrite: true, sortAlphabetically: false });
	assert.ok(r.content.includes("新笔记"));
	assert.ok(!r.content.includes("旧笔记"));
});
```

同时把现有用例中的 entry 字面量统一补 `note: ""`，并把旧数据行断言改为 5 列（例如 `| Server |  | 服务器 |  |  |`）。删除原 `旧 5 列（含例句）的第四列被丢弃` 用例，由上面的 `旧 5 列（例句）迁移到笔记列` 取代。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test`
Expected: FAIL — `CANONICAL_HEADER_LINE` 仍是 4 列 / `note` 类型不存在。

- [ ] **Step 3: 实现**

`settings.ts`：`VocabEntry` 增加 `note: string`。

`logic.ts`：

```ts
export const CANONICAL_HEADER = ["单词", "音标", "释义", "笔记", "日期"];
export const CANONICAL_SEPARATOR = "| --- | --- | --- | --- | --- |";
```

`upsertTable` 中：

- `newRowCells = [entry.word, entry.phonetic, entry.meaning, entry.note, entry.date]`。
- 迁移循环改为：

```ts
function migrateCells(cells: string[]): string[] {
	if (cells.length === 2) return [cells[0], "", cells[1], "", ""];
	if (cells.length === 4) return [cells[0], cells[1], cells[2], "", cells[3]];
	if (cells.length === 5) return cells;
	if (cells.length < 5) {
		const padded = [...cells];
		while (padded.length < 5) padded.push("");
		return padded;
	}
	return cells.slice(0, 5);
}
```

- 删除旧的「第四列像英文例句就丢弃」兜底（`logic.ts:144-147`）。
- 覆盖分支改为：

```ts
const oldCells = parseCells(workingLines[duplicateIndex]);
const note = entry.note.trim() !== "" ? entry.note : (oldCells[3] ?? "");
workingLines[duplicateIndex] = buildRow([entry.word, entry.phonetic, entry.meaning, note, entry.date]);
```

`main.ts` 的 `addWordToTable` 创建 entry 时补 `note: ""`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test`
Expected: PASS，所有用例绿。

- [ ] **Step 5: 提交**

```bash
git add logic.ts settings.ts logic.test.ts main.ts
git commit -m "feat(vocab): 词表升级为 5 列并保留笔记"
```

---

### Task 2: Manggo 请求解析（纯逻辑）

**Files:**
- Create: `manggo.ts`
- Create: `manggo.test.ts`
- Modify: `package.json` 的 `test` 脚本（纳入新测试文件，见 Step 5）
- Modify: `tsconfig.json` 的 `include`（增加 `manggo.ts`、`manggo.test.ts`）

**Interfaces:**
- Consumes: `VocabEntry`（Task 1）。
- Produces:
  - `type ParseWordbookResult = { ok: true; entry: VocabEntry } | { ok: false; error: string }`
  - `parseWordbookPayload(payload: unknown, date: string): ParseWordbookResult`

- [ ] **Step 1: 写失败测试**

`manggo.test.ts`：

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseWordbookPayload } from "./manggo.ts";

describe("parseWordbookPayload", () => {
	it("普通翻译", () => {
		const r = parseWordbookPayload({ sourceText: "  Hello   world ", translatedText: "你好", translationResult: "你好" }, "2026-12-04");
		assert.deepEqual(r, { ok: true, entry: { word: "Hello world", phonetic: "", meaning: "你好", note: "", date: "2026-12-04" } });
	});
	it("词典结果取第一个音标", () => {
		const r = parseWordbookPayload({
			sourceText: "server",
			translatedText: "服务器",
			translationResult: { kind: "dictionary", dictionary: { word: "server", pronunciations: [{ phonetic: "/ˈsɜːvə/" }] } },
		}, "2026-12-04");
		assert.equal(r.ok && r.entry.phonetic, "/ˈsɜːvə/");
	});
	it("多行译文压成一行", () => {
		const r = parseWordbookPayload({ sourceText: "server", translatedText: "服务器\n服务端", translationResult: "" }, "2026-12-04");
		assert.equal(r.ok && r.entry.meaning, "服务器；服务端");
	});
	it("缺原文报错", () => {
		assert.deepEqual(parseWordbookPayload({ translatedText: "你好" }, "2026-12-04"), { ok: false, error: "缺少单词原文" });
	});
	it("空白原文报错", () => {
		assert.deepEqual(parseWordbookPayload({ sourceText: "   ", translatedText: "你好" }, "2026-12-04"), { ok: false, error: "缺少单词原文" });
	});
	it("原文截断到 120 字符", () => {
		const r = parseWordbookPayload({ sourceText: "a".repeat(200), translatedText: "x" }, "2026-12-04");
		assert.equal(r.ok && r.entry.word.length, 120);
	});
	it("音标缺失时为空字符串", () => {
		const r = parseWordbookPayload({ sourceText: "server", translatedText: "服务器", translationResult: { kind: "dictionary", dictionary: {} } }, "2026-12-04");
		assert.equal(r.ok && r.entry.phonetic, "");
	});
	it("非对象请求体报错", () => {
		assert.deepEqual(parseWordbookPayload(null, "2026-12-04"), { ok: false, error: "请求体必须是 JSON 对象" });
	});
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test manggo.test.ts`
Expected: FAIL — 找不到 `./manggo.ts`。

- [ ] **Step 3: 实现 `manggo.ts`**

```ts
import type { VocabEntry } from "./settings.ts";

export type ParseWordbookResult = { ok: true; entry: VocabEntry } | { ok: false; error: string };

export function parseWordbookPayload(payload: unknown, date: string): ParseWordbookResult {
	// 1. 校验对象；2. sourceText 归一（trim、空白压一）并截断 120；
	// 3. translatedText 按行拆分、去空行、用「；」连接；
	// 4. translationResult.kind === "dictionary" 时取 dictionary.pronunciations
	//    第一个非空 phonetic，缺失返回 ""；
	// 5. note 恒为 ""。
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test manggo.test.ts`
Expected: PASS（8 个用例）。

- [ ] **Step 5: 把新测试纳入脚本并提交**

`package.json` 的 `test` 改为：

```json
"test": "node --test logic.test.ts manggo.test.ts"
```

```bash
git add manggo.ts manggo.test.ts package.json tsconfig.json
git commit -m "feat(manggo): 解析 Manggo 生词本请求"
```

---

### Task 3: 本地 HTTP 收词口

**Files:**
- Create: `bridge.ts`
- Create: `bridge.test.ts`
- Modify: `package.json` 的 `test` 脚本
- Modify: `tsconfig.json` 的 `include`（增加 `bridge.ts`、`bridge.test.ts`）
- Modify: `esbuild.config.mjs` 的 `external` 数组

**Interfaces:**
- Consumes: `VocabEntry`、`parseWordbookPayload` 的返回类型 `ParseWordbookResult`。
- Produces:
  - `type BridgeWriteResult = "added" | "updated" | "skipped" | "refused"`
  - `class WordbookBridge`，构造参数 `{ port: number; token: string; parse: (payload: unknown) => ParseWordbookResult; handle: (entry: VocabEntry) => Promise<BridgeWriteResult>; log?: (message: string, error?: unknown) => void }`
  - `start(): Promise<void>`（幂等）、`stop(): Promise<void>`、`get boundPort(): number | null`

- [ ] **Step 1: 写失败测试**

`bridge.test.ts`（每个用例 `try/finally` 关闭服务）：

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WordbookBridge } from "./bridge.ts";

function makeBridge(overrides = {}) {
	return new WordbookBridge({
		port: 0,
		token: "",
		parse: () => ({ ok: true, entry: { word: "hello", phonetic: "", meaning: "你好", note: "", date: "2026-12-04" } }),
		handle: async () => "added",
		log: () => {},
		...overrides,
	});
}

async function post(bridge: WordbookBridge, body: string, path = "/wordbook", headers: Record<string, string> = {}) {
	return fetch(`http://127.0.0.1:${bridge.boundPort}${path}`, {
		method: "POST",
		headers: { "Content-Type": "application/json", ...headers },
		body,
	});
}
```

用例与断言：

1. 正常写入 → 200，`{ success: true, message: "已添加：hello" }`，`handle` 收到 entry。
2. token 非空：无 Authorization → 401；`Bearer wrong` → 401；`Bearer right` → 200。
3. `GET /wordbook` → 405，`Allow: POST`。
4. `Content-Type: text/plain` → 415。
5. body 超过 256 KiB → 413。
6. body 为 `"{bad"` → 400。
7. `parse` 返回 `{ ok: false, error: "缺少单词原文" }` → 400 且 message 含该错误。
8. `handle` 返回 `"skipped"` → 200 且 message 为 `已存在：hello（未覆盖）`；返回 `"refused"` → 409 且 `success: false`。
9. 重复 `start()` 不抛错；`stop()` 后 `boundPort` 为 `null`。
10. 端口被占用：先用 `node:net` 占住一个随机端口，再用同一端口 `new WordbookBridge(...).start()` → reject，错误码 `EADDRINUSE`。

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test bridge.test.ts`
Expected: FAIL — 找不到 `./bridge.ts`。

- [ ] **Step 3: 实现 `bridge.ts`**

关键行为（签名之外的约束）：

- 用 `node:http` 的 `createServer`，`server.listen(port, "127.0.0.1")`；`boundPort` 从 `server.address()` 读实际端口。
- 路由仅 `POST /wordbook`；其他路径 404，其他方法 405。
- 鉴权在读取 body 之前；token 非空时要求 `authorization === "Bearer " + token`。
- 读取 body 时累计字节，超过 `256 * 1024` 标记超限，`req.resume()` 后返回 413。
- Content-Type 必须以 `application/json` 开头。
- 成功消息：`added` → `已添加：<word>`；`updated` → `已更新：<word>`；`skipped` → `已存在：<word>（未覆盖）`。
- `refused` → 409，message 固定 `写入被中止：检测到表格行数异常减少`。
- 任何异常 → 500 `{ success: false, message: "写入失败：" + 原因 }`，并调用 `log`。
- `stop()` 先 `server.closeAllConnections?.()` 再 `close`。

`esbuild.config.mjs` 的 `external` 增加 `"node:http"`、`"node:net"`。

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test bridge.test.ts`
Expected: PASS（10 个用例）。

- [ ] **Step 5: 纳入测试脚本并提交**

```json
"test": "node --test logic.test.ts manggo.test.ts bridge.test.ts"
```

```bash
git add bridge.ts bridge.test.ts package.json tsconfig.json esbuild.config.mjs
git commit -m "feat(bridge): 新增本地收词口"
```

---

### Task 4: 接进插件（设置、生命周期、写入复用）

**Files:**
- Modify: `settings.ts:1-15`（新增 bridge 设置与默认值）
- Modify: `main.ts:1-4, 10-39, 41-51, 106-153, 174-193, 214-280`
- Modify: `manifest.json`（版本 1.1.0、`isDesktopOnly: true`）
- Modify: `versions.json`
- Modify: `esbuild.config.mjs:10`（`VAULT_PATHS` 增加 B 盘 Vault）

**Interfaces:**
- Consumes: `WordbookBridge`、`parseWordbookPayload`、`BridgeWriteResult`、`todayString`。
- Produces:
  - `VocabCollectorSettings` 新增 `bridgeEnabled: boolean`、`bridgePort: number`、`bridgeToken: string`
  - `private addEntryToTable(entry: VocabEntry, targetPath: string): Promise<"added" | "updated" | "skipped" | "refused" | "failed">`
  - bridge 的 `handle` 回调返回 `BridgeWriteResult`：`"failed"` 必须转成抛错，其余原样返回。

- [ ] **Step 1: 设置与默认值**

`settings.ts` 增加：

```ts
bridgeEnabled: boolean;
bridgePort: number;
bridgeToken: string;
```

默认值：`bridgeEnabled: true`、`bridgePort: 28461`、`bridgeToken: ""`。

- [ ] **Step 2: 重构写入函数**

把 `addWordToTable` 改名为 `addEntryToTable(entry, targetPath)`：

- 新文件分支与 `upsertTable("", entry, opts)` 不变；
- 已存在分支保持备份/编辑器同步逻辑；
- 返回值透传 `r.result`（新增 `"updated"`），`skipped`/`refused` 原样返回；
- 保留一个 `private addWordToTable(word, targetPath)` 包装：构造 `{ word, phonetic: "", meaning: "", note: "", date: todayString() }` 并调用 `addEntryToTable`。

`handleAddWord` 增加 `updated` 分支：`new Notice(\`已更新：${word}\`)`。

- [ ] **Step 3: 生命周期接线**

`main.ts` 顶部引入 `Platform`、`WordbookBridge`、`parseWordbookPayload`。

新增：

```ts
private bridge: WordbookBridge | null = null;

private targetPath(): string {
	return this.settings.targetFile.trim().replace(/^\/+/, "");
}

private async startBridge(): Promise<void> { /* 先 stopBridge；未启用或非桌面端 return；构造 WordbookBridge 并 start；失败 console.error + Notice 端口 */ }

private async stopBridge(): Promise<void> { /* bridge?.stop(); bridge = null */ }
```

- `onload`：`loadSettings()` 之后 `await this.startBridge()`。
- `onunload`：`await this.stopBridge()`。
- `parse` 回调：`(payload) => parseWordbookPayload(payload, todayString())`。
- `handle` 回调：

```ts
handle: async (entry) => {
	const path = this.targetPath();
	if (!path) throw new Error("未配置词汇表文件");
	const r = await this.addEntryToTable(entry, path);
	if (r === "failed") throw new Error("写入词汇表失败");
	new Notice(
		r === "skipped" ? `已存在：${entry.word}（未覆盖）`
		: r === "updated" ? `已更新：${entry.word}`
		: `已添加：${entry.word}`,
	);
	return r;
}
```
- 启动成功 `console.log("[vocab-collector] 收词口已启动：127.0.0.1:<port>")`；失败 `new Notice("收词口启动失败（端口 <port>），请检查端口占用")`。

- [ ] **Step 4: 设置界面**

在设置页末尾加三项：

1. `启用本地收词口`（toggle，默认开）— 说明 Manggo 生词本通过 `127.0.0.1` 写入；改动后 `saveSettings()` + `startBridge()`。
2. `收词口端口`（text，`inputEl.type = "number"`，默认 28461）— 仅接受 1–65535 的整数，非法值不保存；改动后重启。
3. `访问令牌`（text，`inputEl.type = "password"`，默认空）— 说明留空表示不鉴权；改动后重启。

- [ ] **Step 5: 版本与构建目标**

- `manifest.json`：`version` → `1.1.0`，`isDesktopOnly` → `true`。
- `versions.json`：增加 `"1.1.0": "0.15.0"`。
- `esbuild.config.mjs` 的 `VAULT_PATHS` 增加：
  `"B:/Obsidian Vault Collection/Obsidian Vault content"`。

- [ ] **Step 6: 全量测试与类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS / 无类型错误。

- [ ] **Step 7: 提交**

```bash
git add settings.ts main.ts manifest.json versions.json esbuild.config.mjs
git commit -m "feat(bridge): 插件内置本地收词口与设置"
```

---

### Task 5: Manggo 生词本插件

**Files:**
- Create: `manggo-plugin/manggo.plugin.json`
- Create: `manggo-plugin/main.js`
- Create: `manggo-plugin/main.test.js`
- Create: `scripts/pack-manggo.mjs`
- Modify: `package.json`（新增 `pack:manggo` 脚本）

**Interfaces:**
- Consumes: HTTP 契约 `POST /wordbook`，body 为 Manggo `WordbookRequest`，响应 `{ success: boolean; message: string }`。
- Produces: `dist/manggo-obsidian-wordbook.mplugin`。

- [ ] **Step 1: 写清单**

`manggo-plugin/manggo.plugin.json`：

```json
{
  "manifestVersion": 1,
  "id": "com.dumplingandcake.obsidian-wordbook",
  "name": "Obsidian 生词本",
  "version": "1.0.0",
  "description": "把 Manggo 查到的单词写入本机 Obsidian 词汇表。",
  "author": "dumplingandcake",
  "permissions": ["network"],
  "runtime": { "kind": "moejs", "api": "manggo.plugin.v1", "main": "main.js" },
  "services": [
    {
      "id": "obsidian-wordbook",
      "kind": "wordbook",
      "displayName": "Obsidian 生词本",
      "entry": "add",
      "config": [
        {
          "key": "endpoint",
          "label": "收词口地址",
          "control": "text",
          "required": true,
          "default": "http://127.0.0.1:28461/wordbook"
        },
        {
          "key": "token",
          "label": "访问令牌",
          "control": "password",
          "secret": true
        }
      ]
    }
  ]
}
```

- [ ] **Step 2: 写入口测试**

`manggo-plugin/main.test.js`：用假 `utils.fetch` 断言：

1. 成功时 `method`、`Content-Type: application/json`、body 等于 request，返回服务端 message。
2. `config.token` 非空时带 `Authorization: Bearer <token>`；为空时不带。
3. 非 2xx 且响应有 `message` → `add` 抛出该 message。
4. 非 2xx 且响应非 JSON → 抛出含 `HTTP 500` 的错误。
5. `endpoint` 为空 → 返回 `{ success: false, message: "未配置收词口地址" }` 且不调用 fetch。

- [ ] **Step 3: 跑测试确认失败**

Run: `node --test manggo-plugin/main.test.js`
Expected: FAIL — `main.js` 不存在或无导出。

- [ ] **Step 4: 实现 `main.js`**

```js
export async function add(request, { config, utils }) {
	// endpoint 空 -> { success:false, message:"未配置收词口地址" }
	// headers: Content-Type: application/json；token 非空时加 Authorization
	// fetch(config.endpoint, { method:"POST", headers, body: JSON.stringify(request) })
	// 读响应 JSON（失败则忽略），非 2xx 抛 Error(响应 message || `写入失败：HTTP ${status}`)
	// 成功返回 { success:true, message: 响应 message || "已写入 Obsidian 词汇表" }
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `node --test manggo-plugin/main.test.js`
Expected: PASS（5 个用例）。

- [ ] **Step 6: 打包脚本**

`scripts/pack-manggo.mjs`：用 PowerShell `Compress-Archive` 把
`manggo-plugin/manggo.plugin.json` 与 `manggo-plugin/main.js` 压到 `dist/manggo-obsidian-wordbook.mplugin`
（先压成 `.zip` 再改名；压前清掉旧产物；`main.test.js` 不打包）。

`package.json` 增加：

```json
"pack:manggo": "node scripts/pack-manggo.mjs"
```

Run: `pnpm pack:manggo`
Expected: 生成 `dist/manggo-obsidian-wordbook.mplugin`，解压后根目录只有两个文件。

- [ ] **Step 7: 提交**

```bash
git add manggo-plugin scripts package.json
git commit -m "feat(manggo): 新增 Obsidian 生词本插件"
```

---

### Task 6: 文档、构建与交付

**Files:**
- Modify: `README.md`
- Modify: `AGENTS.md`
- Modify: `package.json`（`test` 脚本纳入 `manggo-plugin/main.test.js`）

**Interfaces:**
- Consumes: 前五个任务的全部实现。
- Produces: 可安装的插件文件与验收清单。

- [ ] **Step 1: 更新测试脚本**

```json
"test": "node --test logic.test.ts manggo.test.ts bridge.test.ts manggo-plugin/main.test.js"
```

- [ ] **Step 2: 更新 README**

必须写清：

- 词表 5 列 `单词 | 音标 | 释义 | 笔记 | 日期`；旧 4 列/旧 2 列/旧 5 列（例句）迁移规则。
- 三个新设置：启用本地收词口、端口（默认 28461）、访问令牌（留空不鉴权）。
- Manggo 侧安装：`pnpm pack:manggo` 生成 `.mplugin` → Manggo「插件管理 → 安装插件」
  → 添加生词本服务 → 填地址与令牌。
- 验收清单：
  1. 旧 4 列表首次收词后变 5 列，日期仍在最后一列；
  2. Manggo 收词后单词/音标/释义齐全，笔记为空；
  3. 重复词提示已存在且不重复写；
  4. 手写笔记后再收录同一词，笔记仍在；
  5. Obsidian 未启动时 Manggo 报「写入失败」；
  6. 端口被占时 Obsidian 弹启动失败提示。

- [ ] **Step 3: 更新 AGENTS.md**

同步：5 列结构、迁移规则、收词口契约（端口/鉴权/256 KiB）、`pnpm pack:manggo`、测试文件清单。

- [ ] **Step 4: 全量验证**

Run: `pnpm test && pnpm typecheck && pnpm build`
Expected: 测试全绿、类型无错、esbuild 输出并打印
`[copy-to-vault] 已拷贝到 B:\Obsidian Vault Collection\Obsidian Vault content\.obsidian\plugins\vocab-collector`。

- [ ] **Step 5: 打包 Manggo 插件**

Run: `pnpm pack:manggo`
Expected: `dist/manggo-obsidian-wordbook.mplugin` 生成。

- [ ] **Step 6: 提交并推送**

```bash
git add README.md AGENTS.md package.json docs
git commit -m "docs(vocab): 补充 Manggo 生词本与 5 列表说明"
git push
```

- [ ] **Step 7: 交付提醒**

告诉团长：

1. Obsidian `Ctrl+P → 重新加载应用`；
2. Manggo 安装 `dist/manggo-obsidian-wordbook.mplugin`；
3. 按 README 验收清单逐条实测（本环境跑不了 Obsidian 桌面端）。
