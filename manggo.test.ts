import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseWordbookPayload } from "./manggo.ts";

describe("parseWordbookPayload", () => {
	it("普通翻译", () => {
		const r = parseWordbookPayload({ sourceText: "  Hello   world ", translatedText: "你好", translationResult: "你好" }, "2026-12-04");
		assert.deepEqual(r, { ok: true, entry: { word: "Hello world", phonetic: "", meaning: "你好", note: "", date: "2026-12-04" } });
	});

	it("词典结果取第一个音标", () => {
		const r = parseWordbookPayload(
			{
				sourceText: "server",
				translatedText: "服务器",
				translationResult: { kind: "dictionary", dictionary: { word: "server", pronunciations: [{ phonetic: "/ˈsɜːvə/" }] } },
			},
			"2026-12-04",
		);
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
		const r = parseWordbookPayload(
			{ sourceText: "server", translatedText: "服务器", translationResult: { kind: "dictionary", dictionary: {} } },
			"2026-12-04",
		);
		assert.equal(r.ok && r.entry.phonetic, "");
	});

	it("非对象请求体报错", () => {
		assert.deepEqual(parseWordbookPayload(null, "2026-12-04"), { ok: false, error: "请求体必须是 JSON 对象" });
	});

	it("中译英时交换单词与释义", () => {
		const r = parseWordbookPayload({ sourceText: "请求", translatedText: "Request", translationResult: "Request" }, "2026-12-04");
		assert.deepEqual(r, { ok: true, entry: { word: "Request", phonetic: "", meaning: "请求", note: "", date: "2026-12-04" } });
	});

	it("中译英多行译文取第一行作单词", () => {
		const r = parseWordbookPayload({ sourceText: "请求", translatedText: "Request\nAsk for", translationResult: "" }, "2026-12-04");
		assert.equal(r.ok && r.entry.word, "Request");
		assert.equal(r.ok && r.entry.meaning, "请求");
	});

	it("中译英时词典音标仍能取到", () => {
		const r = parseWordbookPayload(
			{
				sourceText: "请求",
				translatedText: "Request",
				translationResult: { kind: "dictionary", dictionary: { pronunciations: [{ phonetic: "/rɪˈkwest/" }] } },
			},
			"2026-12-04",
		);
		assert.equal(r.ok && r.entry.word, "Request");
		assert.equal(r.ok && r.entry.phonetic, "/rɪˈkwest/");
	});
});
