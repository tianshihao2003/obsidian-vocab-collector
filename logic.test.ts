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
		const r = upsertTable("", { word: "Server", phonetic: "/s/", meaning: "服务器", date: "2026-08-31" }, { overwrite: false, sortAlphabetically: false });
		assert.equal(r.result, "created");
		assert.ok(r.content.includes(CANONICAL_HEADER_LINE));
		assert.ok(r.content.includes(CANONICAL_SEPARATOR));
		assert.ok(r.content.includes("Server"));
	});

	it("旧 2 列空表头迁移为 4 列", () => {
		const content = ["---", "title: x", "---", "", "|           |       |", "| --------- | ----- |", "| Server    | 服务器   |", ""].join("\n");
		const r = upsertTable(content, { word: "Hello", phonetic: "/h/", meaning: "你好", date: "2026-08-31" }, { overwrite: false, sortAlphabetically: false });
		assert.ok(r.content.includes(CANONICAL_HEADER_LINE));
		assert.ok(r.content.includes("| Server |  | 服务器 |"));
		assert.ok(r.content.includes("Hello"));
	});

	it("旧 5 列（含例句）的第四列被丢弃", () => {
		const oldContent = ["| 单词 | 音标 | 释义 | 例句 | 日期 |", "| --- | --- | --- | --- | --- |", "| Server | /s/ | 服务器 | hello example | 2026-08-31 |"].join("\n");
		const r = upsertTable(oldContent, { word: "Hi", phonetic: "", meaning: "嗨", date: "2026-08-31" }, { overwrite: false, sortAlphabetically: false });
		assert.ok(r.content.includes(CANONICAL_HEADER_LINE));
		assert.ok(!r.content.includes("例句"));
	});

	it("去重跳过", () => {
		const content = [CANONICAL_HEADER_LINE, CANONICAL_SEPARATOR, "| Server | /s/ | 服务器 | 2026-08-31 |"].join("\n");
		const r = upsertTable(content, { word: "server", phonetic: "", meaning: "新", date: "2026-08-31" }, { overwrite: false, sortAlphabetically: false });
		assert.equal(r.result, "skipped");
	});

	it("覆盖更新", () => {
		const content = [CANONICAL_HEADER_LINE, CANONICAL_SEPARATOR, "| Server | /s/ | 服务器 | 2026-08-31 |"].join("\n");
		const r = upsertTable(content, { word: "Server", phonetic: "/new/", meaning: "新释义", date: "2026-08-31" }, { overwrite: true, sortAlphabetically: false });
		assert.equal(r.result, "updated");
		assert.ok(r.content.includes("新释义"));
	});

	it("字母序排序", () => {
		const content = [CANONICAL_HEADER_LINE, CANONICAL_SEPARATOR, "| Zoo |  | 动物园 | 2026-08-31 |"].join("\n");
		const r = upsertTable(content, { word: "Apple", phonetic: "", meaning: "苹果", date: "2026-08-31" }, { overwrite: false, sortAlphabetically: true });
		const idxApple = r.content.indexOf("Apple");
		const idxZoo = r.content.indexOf("Zoo");
		assert.ok(idxApple < idxZoo);
	});

	it("无表格时在 frontmatter 后创建", () => {
		const content = "---\ntitle: 词汇表\n---\n\n正文";
		const r = upsertTable(content, { word: "Hi", phonetic: "", meaning: "嗨", date: "2026-08-31" }, { overwrite: false, sortAlphabetically: false });
		assert.equal(r.result, "created");
		assert.ok(r.content.includes(CANONICAL_HEADER_LINE));
	});
});
