import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fieldsForCreate, fieldsForUpdate, LarkBase } from "../lib/lark.mjs";

const ENTRY = { word: "server", phonetic: "ˈsɜːrvər", meaning: "服务器", note: "", date: "2026-12-07" };

describe("fieldsForCreate / fieldsForUpdate", () => {
	it("新建写单词/音标/释义/日期，音标带斜杠", () => {
		assert.deepEqual(fieldsForCreate(ENTRY), {
			单词: "server",
			音标: "/ˈsɜːrvər/",
			释义: "服务器",
			日期: "2026-12-07",
		});
	});

	it("更新只覆盖释义与音标，不动日期/笔记/分类", () => {
		assert.deepEqual(fieldsForUpdate(ENTRY), {
			音标: "/ˈsɜːrvər/",
			释义: "服务器",
		});
	});

	it("没有音标时省略音标字段", () => {
		const entry = { ...ENTRY, phonetic: "", meaning: "" };
		assert.deepEqual(fieldsForCreate(entry), { 单词: "server", 释义: "", 日期: "2026-12-07" });
		assert.deepEqual(fieldsForUpdate(entry), {});
	});
});

describe("LarkBase.upsert", () => {
	it("命中已有单词时更新", async () => {
		const base = new LarkBase({ baseToken: "b", tableId: "t", cliPath: "cli.js", exec: async () => ({ stdout: "{}" }) });
		const calls = [];
		base.findRecordId = async () => "rec1";
		base.update = async (id, entry) => {
			calls.push(["update", id, entry.word]);
			return "updated";
		};
		base.create = async () => {
			calls.push(["create"]);
			return "added";
		};
		assert.equal(await base.upsert(ENTRY), "updated");
		assert.deepEqual(calls, [["update", "rec1", "server"]]);
	});

	it("没有记录时新建", async () => {
		const base = new LarkBase({ baseToken: "b", tableId: "t", cliPath: "cli.js", exec: async () => ({ stdout: "{}" }) });
		const calls = [];
		base.findRecordId = async () => null;
		base.update = async () => {
			calls.push(["update"]);
			return "updated";
		};
		base.create = async () => {
			calls.push(["create"]);
			return "added";
		};
		assert.equal(await base.upsert(ENTRY), "added");
		assert.deepEqual(calls, [["create"]]);
	});
});

describe("LarkBase 命令构造", () => {
	it("create 使用 batch-create 并带四个字段", async () => {
		const calls = [];
		const base = new LarkBase({
			baseToken: "b",
			tableId: "t",
			cliPath: "cli.js",
			exec: async (file, args) => {
				calls.push({ file, args });
				return { stdout: JSON.stringify({ ok: true }) };
			},
		});
		await base.create(ENTRY);
		const args = calls[0].args;
		assert.equal(args[0], "cli.js");
		assert.deepEqual(args.slice(1, 3), ["base", "+record-batch-create"]);
		const json = JSON.parse(args[args.indexOf("--json") + 1]);
		assert.deepEqual(json.create_records[0], fieldsForCreate(ENTRY));
	});

	it("非 JSON 输出报错", async () => {
		const base = new LarkBase({
			baseToken: "b",
			tableId: "t",
			cliPath: "cli.js",
			exec: async () => ({ stdout: "boom" }),
		});
		await assert.rejects(() => base.create(ENTRY), /不是 JSON/);
	});
});
