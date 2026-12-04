import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lookupPhonetic, normalizePhonetic } from "./phonetic.ts";
import type { JsonFetcher } from "./phonetic.ts";

function fetcher(responses: Record<string, unknown>): JsonFetcher & { calls: string[] } {
	const calls: string[] = [];
	const fn = (async (url: string) => {
		calls.push(url);
		for (const [key, value] of Object.entries(responses)) {
			if (url.includes(key)) return value;
		}
		return null;
	}) as JsonFetcher & { calls: string[] };
	fn.calls = calls;
	return fn;
}

describe("normalizePhonetic", () => {
	it("补斜杠并去空白", () => {
		assert.equal(normalizePhonetic(" dʌn "), "/dʌn/");
		assert.equal(normalizePhonetic("/dʌn/"), "/dʌn/");
		assert.equal(normalizePhonetic(""), "");
		assert.equal(normalizePhonetic(null), "");
	});
});

describe("lookupPhonetic", () => {
	it("优先用有道 usphone", async () => {
		const f = fetcher({ "dict.youdao.com": { ec: { word: [{ usphone: "ˈsɜːrvər" }] } } });
		assert.equal(await lookupPhonetic("server", f), "/ˈsɜːrvər/");
		assert.equal(f.calls.length, 1);
	});

	it("有道没 usphone 时用 ukphone", async () => {
		const f = fetcher({ "dict.youdao.com": { ec: { word: [{ ukphone: "ˈsɜːvə" }] } } });
		assert.equal(await lookupPhonetic("server", f), "/ˈsɜːvə/");
	});

	it("有道失败时退回 Free Dictionary", async () => {
		const f = fetcher({
			"dict.youdao.com": null,
			"dictionaryapi.dev": [{ word: "server", phonetic: "/ˈsɜːvə/", phonetics: [] }],
		});
		assert.equal(await lookupPhonetic("server", f), "/ˈsɜːvə/");
		assert.equal(f.calls.length, 2);
	});

	it("Free Dictionary 的 phonetics[].text 兜底", async () => {
		const f = fetcher({ "dictionaryapi.dev": [{ phonetics: [{ text: "ˈsɝvɚ" }] }] });
		assert.equal(await lookupPhonetic("server", f), "/ˈsɝvɚ/");
	});

	it("两个源都没有时返回空", async () => {
		const f = fetcher({});
		assert.equal(await lookupPhonetic("server", f), "");
	});

	it("短语和非英文不查询", async () => {
		const f = fetcher({});
		assert.equal(await lookupPhonetic("look up", f), "");
		assert.equal(await lookupPhonetic("服务器", f), "");
		assert.equal(f.calls.length, 0);
	});

	it("fetch 抛错时安全返回空", async () => {
		const f: JsonFetcher = async () => {
			throw new Error("network");
		};
		assert.equal(await lookupPhonetic("server", f), "");
	});
});
