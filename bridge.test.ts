import assert from "node:assert/strict";
import { createServer as createNetServer } from "node:net";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { MAX_BODY_BYTES, WordbookBridge } from "./bridge.ts";
import type { WordbookBridgeOptions } from "./bridge.ts";
import type { VocabEntry } from "./settings.ts";

function defaultEntry(): VocabEntry {
	return { word: "hello", phonetic: "", meaning: "你好", note: "", date: "2026-12-04" };
}

function makeBridge(overrides: Partial<WordbookBridgeOptions> = {}): WordbookBridge {
	return new WordbookBridge({
		port: 0,
		token: "",
		parse: () => ({ ok: true, entry: defaultEntry() }),
		handle: async () => "added",
		log: () => {},
		...overrides,
	});
}

async function startBridge(overrides: Partial<WordbookBridgeOptions> = {}): Promise<WordbookBridge> {
	const bridge = makeBridge(overrides);
	await bridge.start();
	return bridge;
}

function post(
	bridge: WordbookBridge,
	body: string,
	init: { path?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
	return fetch(`http://127.0.0.1:${bridge.boundPort}${init.path ?? "/wordbook"}`, {
		method: "POST",
		headers: { "Content-Type": "application/json", ...init.headers },
		body,
	});
}

describe("WordbookBridge", () => {
	it("正常写入", async () => {
		let received: VocabEntry | null = null;
		const bridge = await startBridge({
			handle: async (entry) => {
				received = entry;
				return "added";
			},
		});
		try {
			const res = await post(bridge, JSON.stringify({ sourceText: "hello" }));
			assert.equal(res.status, 200);
			assert.deepEqual(await res.json(), { success: true, message: "已添加：hello" });
			assert.deepEqual(received, defaultEntry());
		} finally {
			await bridge.stop();
		}
	});

	it("token 鉴权", async () => {
		const bridge = await startBridge({ token: "secret" });
		try {
			const body = JSON.stringify({ sourceText: "hello" });
			assert.equal((await post(bridge, body)).status, 401);
			assert.equal((await post(bridge, body, { headers: { Authorization: "Bearer wrong" } })).status, 401);
			assert.equal((await post(bridge, body, { headers: { Authorization: "Bearer secret" } })).status, 200);
		} finally {
			await bridge.stop();
		}
	});

	it("非 POST 返回 405 且带 Allow", async () => {
		const bridge = await startBridge();
		try {
			const res = await fetch(`http://127.0.0.1:${bridge.boundPort}/wordbook`);
			assert.equal(res.status, 405);
			assert.equal(res.headers.get("allow"), "POST");
		} finally {
			await bridge.stop();
		}
	});

	it("非 JSON Content-Type 返回 415", async () => {
		const bridge = await startBridge();
		try {
			const res = await post(bridge, "hello", { headers: { "Content-Type": "text/plain" } });
			assert.equal(res.status, 415);
		} finally {
			await bridge.stop();
		}
	});

	it("超过 256 KiB 返回 413", async () => {
		const bridge = await startBridge();
		try {
			const res = await post(bridge, "x".repeat(MAX_BODY_BYTES + 1));
			assert.equal(res.status, 413);
		} finally {
			await bridge.stop();
		}
	});

	it("非法 JSON 返回 400", async () => {
		const bridge = await startBridge();
		try {
			const res = await post(bridge, "{bad");
			assert.equal(res.status, 400);
			assert.deepEqual(await res.json(), { success: false, message: "请求体不是合法 JSON" });
		} finally {
			await bridge.stop();
		}
	});

	it("parse 失败返回 400 与错误信息", async () => {
		const bridge = await startBridge({ parse: () => ({ ok: false, error: "缺少单词原文" }) });
		try {
			const res = await post(bridge, "{}");
			assert.equal(res.status, 400);
			assert.deepEqual(await res.json(), { success: false, message: "缺少单词原文" });
		} finally {
			await bridge.stop();
		}
	});

	it("skipped 与 refused 的响应", async () => {
		const skipped = await startBridge({ handle: async () => "skipped" });
		try {
			const res = await post(skipped, "{}");
			assert.equal(res.status, 200);
			assert.deepEqual(await res.json(), { success: true, message: "已存在：hello（未覆盖）" });
		} finally {
			await skipped.stop();
		}

		const refused = await startBridge({ handle: async () => "refused" });
		try {
			const res = await post(refused, "{}");
			assert.equal(res.status, 409);
			assert.deepEqual(await res.json(), { success: false, message: "写入被中止：检测到表格行数异常减少" });
		} finally {
			await refused.stop();
		}
	});

	it("重复 start 不抛错，stop 后 boundPort 为 null", async () => {
		const bridge = await startBridge();
		try {
			await bridge.start();
			assert.equal(typeof bridge.boundPort, "number");
		} finally {
			await bridge.stop();
		}
		assert.equal(bridge.boundPort, null);
	});

	it("端口被占用时 start 抛 EADDRINUSE", async () => {
		const blocker = createNetServer();
		await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
		const port = (blocker.address() as AddressInfo).port;
		const bridge = makeBridge({ port });
		try {
			await assert.rejects(
				() => bridge.start(),
				(error: NodeJS.ErrnoException) => error.code === "EADDRINUSE",
			);
		} finally {
			await new Promise<void>((resolve) => blocker.close(() => resolve()));
			await bridge.stop();
		}
	});
});
