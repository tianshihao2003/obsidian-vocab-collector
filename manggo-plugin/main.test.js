import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { add } from "./main.js";

const ENDPOINT = "http://127.0.0.1:28461/wordbook";

function mockResponse(status, payload) {
	return {
		ok: status >= 200 && status < 300,
		status,
		async json() {
			if (payload === undefined) throw new Error("not json");
			return payload;
		},
	};
}

function mockUtils(response) {
	const calls = [];
	return {
		calls,
		fetch: async (url, init) => {
			calls.push({ url, init });
			return response;
		},
	};
}

describe("Manggo wordbook add", () => {
	it("成功时 POST JSON 并返回服务端 message", async () => {
		const utils = mockUtils(mockResponse(200, { success: true, message: "已添加：hello" }));
		const request = { sourceText: "hello", translatedText: "你好", sourceLanguage: "en-US", targetLanguage: "zh-Hans" };

		const result = await add(request, { config: { endpoint: ENDPOINT }, utils });

		assert.deepEqual(result, { success: true, message: "已添加：hello" });
		assert.equal(utils.calls.length, 1);
		assert.equal(utils.calls[0].url, ENDPOINT);
		assert.equal(utils.calls[0].init.method, "POST");
		assert.equal(utils.calls[0].init.headers["Content-Type"], "application/json");
		assert.deepEqual(JSON.parse(utils.calls[0].init.body), request);
	});

	it("token 非空时带 Bearer，留空时不带", async () => {
		const withToken = mockUtils(mockResponse(200, { success: true }));
		await add({}, { config: { endpoint: ENDPOINT, token: "abc" }, utils: withToken });
		assert.equal(withToken.calls[0].init.headers.Authorization, "Bearer abc");

		const withoutToken = mockUtils(mockResponse(200, { success: true }));
		await add({}, { config: { endpoint: ENDPOINT, token: "" }, utils: withoutToken });
		assert.equal(withoutToken.calls[0].init.headers.Authorization, undefined);
	});

	it("非 2xx 且响应有 message 时抛出该 message", async () => {
		const utils = mockUtils(mockResponse(409, { success: false, message: "已存在：hello（未覆盖）" }));
		await assert.rejects(
			() => add({}, { config: { endpoint: ENDPOINT }, utils }),
			/已存在：hello（未覆盖）/,
		);
	});

	it("非 2xx 且响应非 JSON 时抛出 HTTP 状态", async () => {
		const utils = mockUtils(mockResponse(500, undefined));
		await assert.rejects(
			() => add({}, { config: { endpoint: ENDPOINT }, utils }),
			/HTTP 500/,
		);
	});

	it("endpoint 为空时直接返回失败且不调用 fetch", async () => {
		const utils = mockUtils(mockResponse(200, { success: true }));
		const result = await add({}, { config: { endpoint: "" }, utils });
		assert.deepEqual(result, { success: false, message: "未配置收词口地址" });
		assert.equal(utils.calls.length, 0);
	});
});
