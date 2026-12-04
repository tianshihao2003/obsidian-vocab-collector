/** 本地收词口：只监听 127.0.0.1，接收 Manggo 生词本插件的 POST。 */
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { ParseWordbookResult } from "./manggo.ts";
import type { VocabEntry } from "./settings.ts";

export const MAX_BODY_BYTES = 256 * 1024;

export type BridgeWriteResult = "added" | "updated" | "skipped" | "refused";

export interface WordbookBridgeOptions {
	port: number;
	token: string;
	parse: (payload: unknown) => ParseWordbookResult;
	handle: (entry: VocabEntry) => Promise<BridgeWriteResult>;
	log?: (message: string, error?: unknown) => void;
}

function messageFor(result: BridgeWriteResult, word: string): string {
	switch (result) {
		case "added":
			return `已添加：${word}`;
		case "updated":
			return `已更新：${word}`;
		case "skipped":
			return `已存在：${word}（未覆盖）`;
		case "refused":
			return "写入被中止：检测到表格行数异常减少";
	}
}

/** 读取请求体；超过上限返回 null。 */
function readBody(req: IncomingMessage): Promise<string | null> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let total = 0;
		let tooLarge = false;
		req.on("data", (chunk: Buffer) => {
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

export class WordbookBridge {
	private readonly options: WordbookBridgeOptions;
	private server: Server | null = null;
	private port: number | null = null;

	constructor(options: WordbookBridgeOptions) {
		this.options = options;
	}

	get boundPort(): number | null {
		return this.port;
	}

	async start(): Promise<void> {
		if (this.server) return;
		const server = createServer((req, res) => {
			void this.handleRequest(req, res);
		});
		await new Promise<void>((resolve, reject) => {
			const onError = (error: Error) => reject(error);
			server.once("error", onError);
			server.listen(this.options.port, "127.0.0.1", () => {
				server.off("error", onError);
				resolve();
			});
		});
		this.server = server;
		this.port = (server.address() as AddressInfo).port;
	}

	async stop(): Promise<void> {
		const server = this.server;
		if (!server) return;
		this.server = null;
		this.port = null;
		server.closeAllConnections?.();
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
		});
	}

	private log(message: string, error?: unknown): void {
		this.options.log?.(message, error);
	}

	private send(res: ServerResponse, status: number, success: boolean, message: string): void {
		if (res.writableEnded) return;
		const body = JSON.stringify({ success, message });
		res.writeHead(status, {
			"Content-Type": "application/json; charset=utf-8",
			"Content-Length": Buffer.byteLength(body),
		});
		res.end(body);
	}

	private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
		try {
			const url = new URL(req.url ?? "/", "http://127.0.0.1");
			if (url.pathname !== "/wordbook") {
				this.send(res, 404, false, "Not Found");
				return;
			}
			if (req.method !== "POST") {
				res.setHeader("Allow", "POST");
				this.send(res, 405, false, "Method Not Allowed");
				return;
			}
			if (this.options.token !== "" && req.headers.authorization !== `Bearer ${this.options.token}`) {
				this.send(res, 401, false, "未授权");
				return;
			}
			const contentType = String(req.headers["content-type"] ?? "").toLowerCase();
			if (!contentType.startsWith("application/json")) {
				this.send(res, 415, false, "Content-Type 必须是 application/json");
				return;
			}

			const body = await readBody(req);
			if (body === null) {
				this.send(res, 413, false, "请求体超过 256 KiB");
				return;
			}

			let payload: unknown;
			try {
				payload = JSON.parse(body);
			} catch {
				this.send(res, 400, false, "请求体不是合法 JSON");
				return;
			}

			const parsed = this.options.parse(payload);
			if (!parsed.ok) {
				this.send(res, 400, false, parsed.error);
				return;
			}

			const result = await this.options.handle(parsed.entry);
			if (result === "refused") {
				this.send(res, 409, false, messageFor(result, parsed.entry.word));
				return;
			}
			this.send(res, 200, true, messageFor(result, parsed.entry.word));
		} catch (error) {
			this.log("收词口处理失败", error);
			const reason = error instanceof Error ? error.message : String(error);
			this.send(res, 500, false, `写入失败：${reason}`);
		}
	}
}
