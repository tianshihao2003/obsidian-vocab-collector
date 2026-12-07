/** 调用官方 lark-cli 读写多维表格；只依赖 Node 内置模块。 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { normalizePhonetic } from "./wordbook.mjs";

const execFileAsync = promisify(execFile);

/** 新建：单词、释义、日期，有音标才写音标。 */
export function fieldsForCreate(entry) {
	const fields = { 单词: entry.word, 释义: entry.meaning, 日期: entry.date };
	if (entry.phonetic) fields.音标 = normalizePhonetic(entry.phonetic);
	return fields;
}

/** 更新：只覆盖释义与音标，不动日期、笔记、分类。 */
export function fieldsForUpdate(entry) {
	const fields = {};
	if (entry.meaning) fields.释义 = entry.meaning;
	if (entry.phonetic) fields.音标 = normalizePhonetic(entry.phonetic);
	return fields;
}

export class LarkBase {
	constructor({ baseToken, tableId, cliPath, nodePath = process.execPath, timeoutMs = 20000, exec = execFileAsync }) {
		this.baseToken = baseToken;
		this.tableId = tableId;
		this.cliPath = cliPath;
		this.nodePath = nodePath;
		this.timeoutMs = timeoutMs;
		this.exec = exec;
	}

	async run(args) {
		const { stdout } = await this.exec(this.nodePath, [this.cliPath, ...args], {
			timeout: this.timeoutMs,
			windowsHide: true,
			maxBuffer: 10 * 1024 * 1024,
			cwd: tmpdir(),
		});
		const text = String(stdout);
		const start = text.indexOf("{");
		if (start < 0) throw new Error(`lark-cli 输出不是 JSON：${text.slice(0, 200)}`);
		const data = JSON.parse(text.slice(start));
		if (data.ok === false) throw new Error(data.error?.message ?? "lark-cli 调用失败");
		return data;
	}

	baseArgs(resource) {
		return ["base", resource, "--base-token", this.baseToken, "--table-id", this.tableId];
	}

	async findRecordId(word) {
		const dir = await mkdtemp(join(tmpdir(), "feishu-wordbook-"));
		const output = join(dir, "query.ndjson");
		const filter = JSON.stringify({ logic: "and", conditions: [["单词", "==", word]] });
		try {
			await this.run([
				...this.baseArgs("+record-list"),
				"--filter-json",
				filter,
				"--format",
				"ndjson",
				"--output",
				output,
				"--limit",
				"10",
			]);
			const text = await readFile(output, "utf8").catch(() => "");
			const rows = text
				.split(/\r?\n/)
				.filter(Boolean)
				.map((line) => JSON.parse(line));
			return rows.find((row) => row["单词"] === word)?.record_id ?? null;
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	}

	async create(entry) {
		await this.run([
			...this.baseArgs("+record-batch-create"),
			"--json",
			JSON.stringify({ create_records: [fieldsForCreate(entry)] }),
		]);
		return "added";
	}

	async update(recordId, entry) {
		await this.run([
			...this.baseArgs("+record-batch-update"),
			"--json",
			JSON.stringify({ update_records: { [recordId]: fieldsForUpdate(entry) } }),
		]);
		return "updated";
	}

	/** 按「单词」精确查重：存在则更新，不存在则新建。 */
	async upsert(entry) {
		const recordId = await this.findRecordId(entry.word);
		if (recordId) return this.update(recordId, entry);
		return this.create(entry);
	}
}
