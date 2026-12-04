import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SETTINGS, normalizeSettings } from "./settings.ts";

describe("normalizeSettings", () => {
	it("空数据返回完整默认值", () => {
		assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
		assert.deepEqual(normalizeSettings(undefined), DEFAULT_SETTINGS);
		assert.deepEqual(normalizeSettings("bad"), DEFAULT_SETTINGS);
	});

	it("旧 data.json 缺新字段时保留默认端口与令牌", () => {
		const s = normalizeSettings({ targetFile: "a.md", overwriteExisting: true, sortAlphabetically: false, openAfterAdd: false });
		assert.equal(s.targetFile, "a.md");
		assert.equal(s.overwriteExisting, true);
		assert.equal(s.bridgePort, 28461);
		assert.equal(s.bridgeToken, "");
		assert.equal(s.bridgeEnabled, true);
		assert.equal(s.autoPhonetic, true);
	});

	it("合法新字段覆盖默认值", () => {
		const s = normalizeSettings({ bridgeEnabled: false, bridgePort: 30000, bridgeToken: "abc" });
		assert.equal(s.bridgeEnabled, false);
		assert.equal(s.bridgePort, 30000);
		assert.equal(s.bridgeToken, "abc");
	});

	it("非法端口回退默认值", () => {
		for (const bridgePort of [0, -1, 70000, 1.5, Number.NaN, "28461", null]) {
			assert.equal(normalizeSettings({ bridgePort }).bridgePort, 28461);
		}
	});
});
