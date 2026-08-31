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

function coerceTranslateResult(raw: unknown, fallbackWord: string): TranslateResult {
	if (raw && typeof raw === "object") {
		const r = raw as Record<string, unknown>;
		return {
			phonetic: typeof r.phonetic === "string" ? r.phonetic : "",
			meaning: typeof r.meaning === "string" ? r.meaning : (typeof r.translation === "string" ? r.translation : ""),
			example: typeof r.example === "string" ? r.example : (typeof r.sentence === "string" ? r.sentence : ""),
		};
	}
	if (typeof raw === "string") {
		return { phonetic: "", meaning: raw, example: "" };
	}
	return { phonetic: "", meaning: "", example: fallbackWord };
}

async function callOpenAiCompatible(
	baseUrl: string,
	apiKey: string,
	model: string,
	word: string,
): Promise<TranslateResult | null> {
	const url = `${baseUrl.replace(/\/+$/, "")}/v1/chat/completions`;
	const body = JSON.stringify({
		model,
		messages: [
			{ role: "system", content: TRANSLATE_SYSTEM_PROMPT },
			{ role: "user", content: word },
		],
		temperature: 0.3,
	});
	const res = await requestUrl({
		url,
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${apiKey}`,
		},
		body,
		throw: false,
	});
	if (res.status < 200 || res.status >= 300) return null;
	const json = res.json as unknown;
	const content =
		(json as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content ?? "";
	if (!content) return null;
	const parsed = extractJson(content);
	if (!parsed) return { phonetic: "", meaning: content.slice(0, 200), example: "" };
	return coerceTranslateResult(parsed, word);
}

async function tryCopilotTranslate(app: App, word: string): Promise<TranslateResult | null> {
	const maybePlugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins;
	const copilot = maybePlugins?.["copilot"] as unknown as Record<string, unknown> | undefined;
	if (!copilot) return null;

	// 1) 尝试直接调用 Copilot 暴露的 LLM 方法（不同版本字段名不同，做兼容探测）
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
				} catch {
					// 探测失败，继续下一个
				}
			}
		}
	}

	// 2) 尝试读取 Copilot 的本地存储配置，复用其 Key/BaseUrl/Model 走兼容接口
	try {
		const adapter = (app.vault as unknown as { adapter?: { read?: (p: string) => Promise<string> } }).adapter;
		if (adapter?.read) {
			const raw = await adapter.read(".obsidian/plugins/copilot/data.json");
			const data = JSON.parse(raw) as Record<string, unknown>;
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
			}
		}
	} catch {
		// 读不到 Copilot 配置，降级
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
		const phonetic = (first.phonetic as string) ?? ((first.phonetics as { text?: string }[])?.find((p) => p.text)?.text ?? "");
		const meanings = first.meanings as { definitions?: { definition?: string }[] }[] | undefined;
		const definition = meanings?.[0]?.definitions?.[0]?.definition ?? "";
		// 免费接口没有中文释义，这里仅作英文释义兜底，外层会提示用户手填
		return { phonetic: typeof phonetic === "string" ? phonetic : "", meaning: typeof definition === "string" ? definition : "", example: "" };
	} catch {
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
		const r3 = await freeDictionaryTranslate(clean);
		if (r3) return r3;
		return { phonetic: r?.phonetic ?? "", meaning: r?.meaning ?? "", example: r?.example ?? "" };
	}

	if (settings.aiProvider === "custom") {
		if (settings.customApiKey.trim() !== "") {
			const r = await callOpenAiCompatible(settings.customBaseUrl, settings.customApiKey, settings.customModel, clean);
			if (r) return r;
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
