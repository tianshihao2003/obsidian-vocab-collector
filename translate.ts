import { requestUrl } from "obsidian";
import type { App } from "obsidian";
import type { VocabCollectorSettings } from "./settings.ts";

export interface TranslateResult {
	phonetic: string;
	meaning: string;
	example: string;
}

const TRANSLATE_SYSTEM_PROMPT =
	"你是一个中英词典助手，面向编程与日常通用场景。输入英文单词或短语，返回 JSON：{\\\"phonetic\\\": \\\"/音标/\\\"（如 /səˈvɜːr/，无则空串）, \\\"meaning\\\": \\\"中文释义，多个义项用，隔开，简洁\\\", \\\"example\\\": \\\"英文例句，需包含该词\\\"}。只输出 JSON，不要解释。";

function extractJson(text: string): unknown {
	const trimmed = text.trim();
	try {
		return JSON.parse(trimmed);
	} catch {
		const m = trimmed.match(/\{[\s\S]*\}/);
		if (m) {
			try {
				return JSON.parse(m[0]);
			} catch {
				return null;
			}
		}
		return null;
	}
}

function coerceTranslateResult(raw: unknown, _fallbackWord: string): TranslateResult {
	if (raw && typeof raw === "object") {
		const r = raw as Record<string, unknown>;
		const phonetic = typeof r.phonetic === "string" ? r.phonetic : "";
		const meaning =
			typeof r.meaning === "string"
				? r.meaning
				: typeof r.translation === "string"
					? r.translation
					: typeof r.definition === "string"
						? r.definition
						: "";
		const example =
			typeof r.example === "string" ? r.example : typeof r.sentence === "string" ? r.sentence : "";
		return { phonetic, meaning, example };
	}
	if (typeof raw === "string") {
		return { phonetic: "", meaning: raw, example: "" };
	}
	return { phonetic: "", meaning: "", example: "" };
}

function buildChatUrl(baseUrl: string): string {
	const trimmed = baseUrl.trim().replace(/\/+$/, "");
	if (trimmed.endsWith("/v1")) return `${trimmed}/chat/completions`;
	if (trimmed.endsWith("/chat/completions")) return trimmed;
	if (trimmed.includes("/v1/")) return `${trimmed.replace(/\/+$/, "")}`;
	return `${trimmed}/v1/chat/completions`;
}

async function callOpenAiCompatible(
	baseUrl: string,
	apiKey: string,
	model: string,
	word: string,
): Promise<TranslateResult | null> {
	const url = buildChatUrl(baseUrl);
	const modelId = model.trim();
	const body = JSON.stringify({
		model: modelId,
		messages: [
			{ role: "system", content: TRANSLATE_SYSTEM_PROMPT },
			{ role: "user", content: word },
		],
		temperature: 0.3,
	});
	let res: Awaited<ReturnType<typeof requestUrl>>;
	try {
		res = await requestUrl({
			url,
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${apiKey.trim()}`,
			},
			body,
			throw: false,
		});
	} catch (e) {
		console.error("[vocab-collector] requestUrl 异常：", e, { url, model: modelId });
		return null;
	}
	if (res.status < 200 || res.status >= 300) {
		console.warn("[vocab-collector] 翻译接口返回非 2xx：", res.status, res.text?.slice?.(0, 500) ?? res.json, {
			url,
			model: modelId,
		});
		return null;
	}
	const json = res.json as unknown;
	const content =
		(json as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content ?? "";
	if (!content) {
		console.warn("[vocab-collector] 翻译接口返回空 content：", json);
		return null;
	}
	const parsed = extractJson(content);
	if (!parsed) return { phonetic: "", meaning: content.slice(0, 200), example: "" };
	return coerceTranslateResult(parsed, word);
}

async function tryCopilotTranslate(app: App, word: string): Promise<TranslateResult | null> {
	const maybePlugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins;
	const copilot = maybePlugins?.["copilot"] as unknown as Record<string, unknown> | undefined;
	if (!copilot) {
		console.warn("[vocab-collector] 未检测到 copilot 插件实例（app.plugins.plugins.copilot 为空）");
		return null;
	}

	const candidates = ["api", "llm", "chain", "copilotApi", "openAiApi"] as const;
	for (const key of candidates) {
		const api = copilot[key] as unknown as Record<string, unknown> | undefined;
		if (!api) continue;
		for (const fn of ["complete", "chat", "generate", "invoke"]) {
			const f = api[fn];
			if (typeof f === "function") {
				try {
					const out = await (f as (p: unknown) => Promise<unknown>).call(api, {
						prompt: `${TRANSLATE_SYSTEM_PROMPT}\n\n${word}`,
						word,
					});
					if (typeof out === "string") {
						const parsed = extractJson(out);
						if (parsed) return coerceTranslateResult(parsed, word);
						return { phonetic: "", meaning: out.slice(0, 200), example: "" };
					}
					if (out && typeof out === "object") return coerceTranslateResult(out, word);
				} catch (e) {
					console.warn("[vocab-collector] copilot 探测调用失败：", e);
				}
			}
		}
	}

	try {
		const adapter = (app.vault as unknown as { adapter?: { read?: (p: string) => Promise<string> } }).adapter;
		if (adapter?.read) {
			const raw = await adapter.read(".obsidian/plugins/copilot/data.json");
			const data = JSON.parse(raw) as Record<string, unknown>;
			const activeModels = (data.activeModels as { name: string; provider: string; enabled: boolean; apiKey: string }[] | undefined) ?? [];
			const enabled = activeModels.filter((m) => m.enabled);
			if (enabled.length === 0) {
				console.warn("[vocab-collector] copilot data.json 中无 enabled 模型");
			}
			const apiKey =
				(data.openAIApiKey as string) ??
				(data.openAiApiKey as string) ??
				(data.apiKey as string) ??
				"";
			const baseUrl =
				(data.openAIEmbeddingProxy ?? data.openAiBaseUrl ?? data.baseUrl ?? "https://api.openai.com") as string;
			const model = (data.defaultModel ?? data.model ?? "gpt-4o-mini") as string;
			if (typeof apiKey === "string" && apiKey.trim() !== "") {
				const r = await callOpenAiCompatible(String(baseUrl), String(apiKey), String(model), word);
				if (r) return r;
			} else {
				console.warn("[vocab-collector] copilot data.json 未配置可用 apiKey，无法复用其接口（isPaidUser/isPlusUser 均为 false，entitlementToken 为空）");
			}
		}
	} catch (e) {
		console.warn("[vocab-collector] 读取 copilot data.json 失败：", e);
	}
	return null;
}

async function freeDictionaryTranslate(word: string): Promise<TranslateResult | null> {
	try {
		const res = await requestUrl({
			url: `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
			method: "GET",
			throw: false,
		});
		if (res.status < 200 || res.status >= 300) return null;
		const arr = res.json as unknown[];
		if (!Array.isArray(arr) || arr.length === 0) return null;
		const first = arr[0] as Record<string, unknown>;
		const phonetic =
			(first.phonetic as string) ?? ((first.phonetics as { text?: string }[])?.find((p) => p.text)?.text ?? "");
		const meanings = first.meanings as { definitions?: { definition?: string }[] }[] | undefined;
		const definition = meanings?.[0]?.definitions?.[0]?.definition ?? "";
		return {
			phonetic: typeof phonetic === "string" ? phonetic : "",
			meaning: typeof definition === "string" ? definition : "",
			example: "",
		};
	} catch (e) {
		console.warn("[vocab-collector] 免费词典请求失败：", e);
		return null;
	}
}

export async function translateWord(
	app: App,
	word: string,
	settings: VocabCollectorSettings,
): Promise<TranslateResult> {
	const clean = word.trim();
	if (clean === "") return { phonetic: "", meaning: "", example: "" };

	if (settings.aiProvider === "copilot") {
		const r = await tryCopilotTranslate(app, clean);
		if (r && r.meaning) return r;
		if (settings.customApiKey.trim() !== "") {
			const r2 = await callOpenAiCompatible(settings.customBaseUrl, settings.customApiKey, settings.customModel, clean);
			if (r2 && r2.meaning) return r2;
		}
		if (r && (r.phonetic || r.meaning || r.example)) return r;
		const r3 = await freeDictionaryTranslate(clean);
		if (r3 && r3.meaning) return r3;
		return { phonetic: r?.phonetic ?? "", meaning: r?.meaning ?? "", example: r?.example ?? "" };
	}

	if (settings.aiProvider === "custom") {
		if (settings.customApiKey.trim() !== "") {
			const r = await callOpenAiCompatible(settings.customBaseUrl, settings.customApiKey, settings.customModel, clean);
			if (r) return r;
		} else {
			console.warn("[vocab-collector] 自定义模式但 apiKey 为空，已降级到免费词典");
		}
		const r2 = await freeDictionaryTranslate(clean);
		if (r2) return r2;
		return { phonetic: "", meaning: "", example: "" };
	}

	const r = await freeDictionaryTranslate(clean);
	if (r) return r;
	if (settings.customApiKey.trim() !== "") {
		const r2 = await callOpenAiCompatible(settings.customBaseUrl, settings.customApiKey, settings.customModel, clean);
		if (r2) return r2;
	}
	return { phonetic: "", meaning: "", example: "" };
}
