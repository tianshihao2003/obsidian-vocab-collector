import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	CANONICAL_HEADER_LINE,
	CANONICAL_SEPARATOR,
	normalizeWord,
	isTableRow,
	isSeparatorRow,
	parseCells,
	buildRow,
	findTableRange,
	upsertTable,
} from "./logic.ts";

describe("normalizeWord", () => {
	it("大小写与空格归一", () => {
		assert.equal(normalizeWord("  Server "), "server");
		assert.equal(normalizeWord("hello  world"), "hello world");
	});
	it("全角转半角", () => {
		assert.equal(normalizeWord("Ｓｅｒｖｅｒ"), "server");
	});
});

describe("isTableRow / isSeparatorRow", () => {
	it("识别表格行", () => {
		assert.equal(isTableRow("| a | b |"), true);
		assert.equal(isTableRow("  | a |"), true);
		assert.equal(isTableRow("not table"), false);
	});
	it("识别分隔行", () => {
		assert.equal(isSeparatorRow("| --- | --- |"), true);
		assert.equal(isSeparatorRow("| :--: | :--: |"), true);
		assert.equal(isSeparatorRow("| a | b |"), false);
	});
});

describe("parseCells / buildRow", () => {
	it("往返", () => {
		const line = "| Server | /səˈvɜːr/ | 服务器 | 2026-08-31 |";
		const cells = parseCells(line);
		assert.deepEqual(cells, ["Server", "/səˈvɜːr/", "服务器", "2026-08-31"]);
		assert.equal(buildRow(cells), line);
	});
	it("转义 |", () => {
		assert.equal(buildRow(["a|b", "c"]), "| a\\|b | c |");
	});
});

describe("findTableRange", () => {
	it("找到表格区", () => {
		const lines = ["---", "title: x", "---", "", "| 单词 | 释义 |", "| --- | --- |", "| a | b |", "other"];
		const r = findTableRange(lines, 3);
		assert.deepEqual(r, { start: 4, end: 6 });
	});
});

describe("upsertTable", () => {
	it("空内容创建新表", () => {
		const r = upsertTable("", { word: "Server", phonetic: "/s/", meaning: "服务器", note: "", date: "2026-08-31" }, { overwrite: false, sortAlphabetically: false });
		assert.equal(r.result, "created");
		assert.ok(r.content.includes(CANONICAL_HEADER_LINE));
		assert.ok(r.content.includes(CANONICAL_SEPARATOR));
		assert.ok(r.content.includes("Server"));
	});

	it("旧 2 列空表头迁移为 5 列", () => {
		const content = ["---", "title: x", "---", "", "|           |       |", "| --------- | ----- |", "| Server    | 服务器   |", ""].join("\n");
		const r = upsertTable(content, { word: "Hello", phonetic: "/h/", meaning: "你好", note: "", date: "2026-08-31" }, { overwrite: false, sortAlphabetically: false });
		assert.ok(r.content.includes(CANONICAL_HEADER_LINE));
		assert.ok(r.content.includes("| Server |  | 服务器 |  |  |"));
		assert.ok(r.content.includes("Hello"));
	});

	it("旧 4 列迁移为 5 列并保留日期", () => {
		const content = ["| 单词 | 音标 | 释义 | 日期 |", "| --- | --- | --- | --- |", "| Server | /s/ | 服务器 | 2026-08-30 |"].join("\n");
		const r = upsertTable(content, { word: "Hi", phonetic: "", meaning: "嗨", note: "", date: "2026-12-04" }, { overwrite: false, sortAlphabetically: false });
		assert.ok(r.content.includes(CANONICAL_HEADER_LINE));
		assert.ok(r.content.includes("| Server | /s/ | 服务器 |  | 2026-08-30 |"));
	});

	it("旧 5 列（例句）迁移到笔记列", () => {
		const content = ["| 单词 | 音标 | 释义 | 例句 | 日期 |", "| --- | --- | --- | --- | --- |", "| Server | /s/ | 服务器 | hello example | 2026-08-30 |"].join("\n");
		const r = upsertTable(content, { word: "Hi", phonetic: "", meaning: "嗨", note: "", date: "2026-12-04" }, { overwrite: false, sortAlphabetically: false });
		assert.ok(r.content.includes(CANONICAL_HEADER_LINE));
		assert.ok(r.content.includes("| Server | /s/ | 服务器 | hello example | 2026-08-30 |"));
	});

	it("去重跳过", () => {
		const content = [CANONICAL_HEADER_LINE, CANONICAL_SEPARATOR, "| Server | /s/ | 服务器 |  | 2026-08-31 |"].join("\n");
		const r = upsertTable(content, { word: "server", phonetic: "", meaning: "新", note: "", date: "2026-08-31" }, { overwrite: false, sortAlphabetically: false });
		assert.equal(r.result, "skipped");
	});

	it("覆盖更新", () => {
		const content = [CANONICAL_HEADER_LINE, CANONICAL_SEPARATOR, "| Server | /s/ | 服务器 |  | 2026-08-31 |"].join("\n");
		const r = upsertTable(content, { word: "Server", phonetic: "/new/", meaning: "新释义", note: "", date: "2026-08-31" }, { overwrite: true, sortAlphabetically: false });
		assert.equal(r.result, "updated");
		assert.ok(r.content.includes("新释义"));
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

	it("字母序排序", () => {
		const content = [CANONICAL_HEADER_LINE, CANONICAL_SEPARATOR, "| Zoo |  | 动物园 |  | 2026-08-31 |"].join("\n");
		const r = upsertTable(content, { word: "Apple", phonetic: "", meaning: "苹果", note: "", date: "2026-08-31" }, { overwrite: false, sortAlphabetically: true });
		const idxApple = r.content.indexOf("Apple");
		const idxZoo = r.content.indexOf("Zoo");
		assert.ok(idxApple < idxZoo);
	});

	it("无表格时在 frontmatter 后创建", () => {
		const content = "---\ntitle: 词汇表\n---\n\n正文";
		const r = upsertTable(content, { word: "Hi", phonetic: "", meaning: "嗨", note: "", date: "2026-08-31" }, { overwrite: false, sortAlphabetically: false });
		assert.equal(r.result, "created");
		assert.ok(r.content.includes(CANONICAL_HEADER_LINE));
	});
});

describe("upsertTable 行数守卫（防清空保护）", () => {
	function dataRows(content: string): number {
		const lines = content.replace(/\r\n/g, "\n").split("\n");
		let header = -1;
		let found = false;
		for (let i = 0; i < lines.length - 1; i++) {
			if (isTableRow(lines[i]) && isSeparatorRow(lines[i + 1])) {
				header = i;
				found = true;
				break;
			}
		}
		if (!found) return 0;
		let n = 0;
		for (let r = header + 2; r < lines.length; r++) {
			if (isTableRow(lines[r])) n++;
			else break;
		}
		return n;
	}

	it("旧 2 列迁移并插入后行数不减", () => {
		const content = ["---", "title: x", "---", "", "|           |       |", "| --------- | ----- |", "| Server    | 服务器   |", "| Community | 社区，社会 |", ""].join("\n");
		const before = dataRows(content);
		const r = upsertTable(content, { word: "Apple", phonetic: "", meaning: "苹果", note: "", date: "2026-09-01" }, { overwrite: false, sortAlphabetically: false });
		assert.ok(r.result === "inserted" || r.result === "created");
		assert.ok(dataRows(r.content) >= before, "迁移+插入后行数不应减少");
	});

	it("旧 4 列迁移后行数不减", () => {
		const content = ["| 单词 | 音标 | 释义 | 日期 |", "| --- | --- | --- | --- |", "| Server | /s/ | 服务器 | 2026-08-31 |", "| Zoo | /z/ | 动物园 | 2026-08-31 |"].join("\n");
		const before = dataRows(content);
		const r = upsertTable(content, { word: "Hi", phonetic: "", meaning: "嗨", note: "", date: "2026-09-01" }, { overwrite: false, sortAlphabetically: false });
		assert.ok(r.result === "inserted");
		assert.ok(dataRows(r.content) >= before, "旧 4 列迁移后行数不应减少");
	});

	it("旧 5 列（含例句）迁移后行数不减", () => {
		const content = ["| 单词 | 音标 | 释义 | 例句 | 日期 |", "| --- | --- | --- | --- | --- |", "| Server | /s/ | 服务器 | hello ex | 2026-08-31 |", "| Zoo | /z/ | 动物园 | a long english sentence here | 2026-08-31 |"].join("\n");
		const before = dataRows(content);
		const r = upsertTable(content, { word: "Hi", phonetic: "", meaning: "嗨", note: "", date: "2026-09-01" }, { overwrite: false, sortAlphabetically: false });
		assert.ok(r.result === "inserted");
		assert.ok(dataRows(r.content) >= before, "旧 5 列迁移后行数不应减少");
	});

	it("去重跳过与覆盖更新均不减少行数", () => {
		const content = [CANONICAL_HEADER_LINE, CANONICAL_SEPARATOR, "| Server | /s/ | 服务器 |  | 2026-08-31 |", "| Zoo | /z/ | 动物园 |  | 2026-08-31 |"].join("\n");
		const before = dataRows(content);
		const skip = upsertTable(content, { word: "server", phonetic: "", meaning: "新", note: "", date: "2026-09-01" }, { overwrite: false, sortAlphabetically: false });
		assert.equal(skip.result, "skipped");
		assert.ok(dataRows(skip.content) >= before);
		const upd = upsertTable(content, { word: "Zoo", phonetic: "/new/", meaning: "新动物园", note: "", date: "2026-09-01" }, { overwrite: true, sortAlphabetically: false });
		assert.equal(upd.result, "updated");
		assert.ok(dataRows(upd.content) >= before);
	});

	it("字母序排序后行数不减", () => {
		const content = [CANONICAL_HEADER_LINE, CANONICAL_SEPARATOR, "| Zoo |  | 动物园 |  | 2026-08-31 |", "| Apple |  | 苹果 |  | 2026-08-31 |"].join("\n");
		const before = dataRows(content);
		const r = upsertTable(content, { word: "Banana", phonetic: "", meaning: "香蕉", note: "", date: "2026-09-01" }, { overwrite: false, sortAlphabetically: true });
		assert.equal(r.result, "inserted");
		assert.ok(dataRows(r.content) >= before);
		const idxApple = r.content.indexOf("Apple");
		const idxBanana = r.content.indexOf("Banana");
		const idxZoo = r.content.indexOf("Zoo");
		assert.ok(idxApple < idxBanana && idxBanana < idxZoo);
	});
});
