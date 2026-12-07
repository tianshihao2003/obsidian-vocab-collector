import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lookupPhonetic, normalizePhonetic, parseWordbook } from "../lib/wordbook.mjs";

function fetcher(responses) {
	const calls = [];
	const fn = async (url) => {
		calls.push(url);
		for (const [key, value] of Object.entries(responses)) {
			if (url.includes(key)) return value;
		}
		return null;
	};
	fn.calls = calls;
	return fn;
}

describe("parseWordbook", () => {
	it("英译中保持方向", () => {
		const r = parseWordbook({ sourceText: "server", translatedText: "服务器", translationResult: "服务器" }, "2026-12-07");
		assert.deepEqual(r, {
			ok: true,
			entry: { word: "server", phonetic: "", meaning: "服务器", note: "", date: "2026-12-07" },
		});
	});

	it("中译英交换方向", () => {
		const r = parseWordbook({ sourceText: "请求", translatedText: "Request", translationResult: "Request" }, "2026-12-07");
		assert.deepEqual(r, {
			ok: true,
			entry: { word: "Request", phonetic: "", meaning: "请求", note: "", date: "2026-12-07" },
		});
	});

	it("多行译文取第一行作单词", () => {
		const r = parseWordbook({ sourceText: "请求", translatedText: "Request\nAsk for", translationResult: "" }, "2026-12-07");
		assert.equal(r.ok && r.entry.word, "Request");
		assert.equal(r.ok && r.entry.meaning, "请求");
	});

	it("词典音标", () => {
		const r = parseWordbook(
			{ sourceText: "server", translatedText: "服务器", translationResult: { kind: "dictionary", dictionary: { pronunciations: [{ phonetic: "ˈsɜːrvər" }] } } },
			"2026-12-07",
		);
		assert.equal(r.ok && r.entry.phonetic, "/ˈsɜːrvər/");
	});

	it("缺原文报错", () => {
		assert.deepEqual(parseWordbook({ translatedText: "你好" }, "2026-12-07"), { ok: false, error: "缺少单词原文" });
	});
});

describe("normalizePhonetic", () => {
	it("补斜杠", () => {
		assert.equal(normalizePhonetic("dʌn"), "/dʌn/");
		assert.equal(normalizePhonetic("/dʌn/"), "/dʌn/");
		assert.equal(normalizePhonetic(null), "");
	});
});

describe("lookupPhonetic", () => {
	it("优先有道", async () => {
		const f = fetcher({ "dict.youdao.com": { ec: { word: [{ usphone: "ˈsɜːrvər" }] } } });
		assert.equal(await lookupPhonetic("server", f), "/ˈsɜːrvər/");
		assert.equal(f.calls.length, 1);
	});

	it("有道失败时退回 Free Dictionary", async () => {
		const f = fetcher({ "dictionaryapi.dev": [{ phonetic: "/ˈsɜːvə/" }] });
		assert.equal(await lookupPhonetic("server", f), "/ˈsɜːvə/");
		assert.equal(f.calls.length, 2);
	});

	it("短语不查询", async () => {
		const f = fetcher({});
		assert.equal(await lookupPhonetic("look up", f), "");
		assert.equal(f.calls.length, 0);
	});
});
