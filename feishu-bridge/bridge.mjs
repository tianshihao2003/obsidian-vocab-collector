/** 飞书生词本收词口：Manggo POST 进来，按单词查重后写入多维表格。 */
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LarkBase } from "./lib/lark.mjs";
import { enrichPhonetic } from "./lib/wordbook.mjs";
import { parseWordbook } from "./lib/wordbook.mjs";

const MAX_BODY_BYTES = 256 * 1024;
const here = dirname(fileURLToPath(import.meta.url));

function loadConfig() {
	const path = process.env.FEISHU_BRIDGE_CONFIG || join(here, "config.json");
	try {
		return JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		console.error(`[feishu-bridge] 读取配置失败：${path}`);
		console.error(`[feishu-bridge] ${error.message}`);
		process.exit(1);
	}
}

function todayString() {
	const d = new Date();
	const pad = (n) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const config = loadConfig();
if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
	console.error("[feishu-bridge] config.port 必须是 1-65535 的整数");
	process.exit(1);
}
if (!config.baseToken || !config.tableId) {
	console.error("[feishu-bridge] config.baseToken 与 config.tableId 必填");
	process.exit(1);
}

const cliPath =
	config.cliPath ||
	join(process.env.APPDATA ?? "", "npm", "node_modules", "@larksuite", "cli", "scripts", "run.js");
if (!existsSync(cliPath)) {
	console.error(`[feishu-bridge] 找不到 lark-cli 入口：${cliPath}`);
	console.error("[feishu-bridge] 请先安装：npm i -g @larksuite/cli，或在 config.json 里填 cliPath");
	process.exit(1);
}

const lark = new LarkBase({
	baseToken: config.baseToken,
	tableId: config.tableId,
	cliPath,
});

let queue = Promise.resolve();
function enqueue(task) {
	const run = queue.then(task, task);
	queue = run.catch(() => {});
	return run;
}

function send(res, status, success, message) {
	if (res.writableEnded) return;
	const body = JSON.stringify({ success, message });
	res.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Content-Length": Buffer.byteLength(body),
	});
	res.end(body);
}

function readBody(req) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let total = 0;
		let tooLarge = false;
		req.on("data", (chunk) => {
			if (tooLarge) return;
			total += chunk.length;
			if (total > MAX_BODY_BYTES) {
				tooLarge = true;
				chunks.length = 0;
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => resolve(tooLarge ? null : Buffer.concat(chunks).toString("utf8")));
		req.on("error", reject);
	});
}

async function handleRequest(req, res) {
	try {
		const url = new URL(req.url ?? "/", "http://127.0.0.1");
		if (url.pathname !== "/wordbook") {
			send(res, 404, false, "Not Found");
			return;
		}
		if (req.method !== "POST") {
			res.setHeader("Allow", "POST");
			send(res, 405, false, "Method Not Allowed");
			return;
		}
		if (config.token && req.headers.authorization !== `Bearer ${config.token}`) {
			send(res, 401, false, "未授权");
			return;
		}
		const contentType = String(req.headers["content-type"] ?? "").toLowerCase();
		if (!contentType.startsWith("application/json")) {
			send(res, 415, false, "Content-Type 必须是 application/json");
			return;
		}

		const body = await readBody(req);
		if (body === null) {
			send(res, 413, false, "请求体超过 256 KiB");
			return;
		}

		let payload;
		try {
			payload = JSON.parse(body);
		} catch {
			send(res, 400, false, "请求体不是合法 JSON");
			return;
		}

		const parsed = parseWordbook(payload, todayString());
		if (!parsed.ok) {
			send(res, 400, false, parsed.error);
			return;
		}

		const entry =
			config.autoPhonetic === false ? parsed.entry : await enrichPhonetic(parsed.entry);
		const result = await enqueue(() => lark.upsert(entry));
		send(res, 200, true, result === "updated" ? `已更新：${entry.word}` : `已添加：${entry.word}`);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		console.error("[feishu-bridge] 写入失败：", reason);
		send(res, 500, false, `写入失败：${reason}`);
	}
}

const server = createServer((req, res) => {
	void handleRequest(req, res);
});

server.on("error", (error) => {
	if (error.code === "EADDRINUSE") {
		console.error(`[feishu-bridge] 端口 ${config.port} 已被占用（桥可能已经在运行）`);
	} else {
		console.error("[feishu-bridge] 启动失败：", error);
	}
	process.exit(1);
});

server.listen(config.port, "127.0.0.1", () => {
	console.log(`[feishu-bridge] 已启动：http://127.0.0.1:${config.port}/wordbook`);
	console.log(`[feishu-bridge] Base ${config.baseToken} / Table ${config.tableId}`);
});

function shutdown() {
	server.close(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
