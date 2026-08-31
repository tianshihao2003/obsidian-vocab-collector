import { Notice, requestUrl } from "obsidian";
import type { App } from "obsidian";
import type { VocabCollectorSettings } from "./settings.ts";
import { OPENCODE_BASE_URL, OPENCODE_FALLBACK_MODELS } from "./settings.ts";

export interface TranslateResult {
	phonetic: string;
	meaning: string;
	example: string;
}

const TRANSLATE_SYSTEM_PROMPT =
	"你是一个中英词典助手，面向编程与日常通用场景。用户输入英文单词或短语，你必须返回 JSON：{\"phonetic\": \"/音标/\"（如 /səˈvɜːr/，无则空串）, \"meaning\": \"中文释义，多个义项用，隔开，简洁\", \"example\": \"英文例句，需包含该词\"}。meaning 必须是中文。只输出 JSON，不要解释。";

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

function stripCodeFence(text: string): string {
	const t = text.trim();
	const m = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
	return m ? m[1].trim() : t;
}

function hasChinese(text: string): boolean {
	return /[\u4e00-\u9fff]/.test(text);
}

function coerceTranslateResult(raw: unknown): TranslateResult {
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

interface RawChatResponse {
	choices?: { message?: { content?: string } }[];
	error?: { message?: string; type?: string };
}

async function requestChatCompletions(
	baseUrl: string,
	apiKey: string,
	model: string,
	word: string,
): Promise<{ content: string | null; error: string | null; status: number }> {
	const url = buildChatUrl(baseUrl);
	const modelId = model.trim();
	const body = JSON.stringify({
		model: modelId,
		messages: [
			{ role: "system", content: TRANSLATE_SYSTEM_PROMPT },
			{ role: "user", content: word },
		],
		temperature: 0.2,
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
		const msg = e instanceof Error ? e.message : String(e);
		console.error("[vocab-collector] requestUrl 异常：", msg, { url, model: modelId });
		return { content: null, error: msg, status: 0 };
	}
	if (res.status < 200 || res.status >= 300) {
		const raw = (res.text ?? JSON.stringify(res.json ?? "")).slice(0, 800);
		console.warn("[vocab-collector] 翻译接口非 2xx：", res.status, raw, { url, model: modelId });
		const j = res.json as RawChatResponse | null;
		const errMsg = j?.error?.message ?? raw;
		return { content: null, error: errMsg, status: res.status };
	}
	const json = res.json as RawChatResponse;
	const content = json?.choices?.[0]?.message?.content ?? "";
	if (!content) {
		console.warn("[vocab-collector] 翻译接口空 content：", json);
		return { content: null, error: "空响应", status: res.status };
	}
	return { content: stripCodeFence(content), error: null, status: res.status };
}

async function callOpenAiCompatible(
	baseUrl: string,
	apiKey: string,
	model: string,
	word: string,
): Promise<TranslateResult | null> {
	const { content, error } = await requestChatCompletions(baseUrl, apiKey, model, word);
	if (error || !content) return null;
	const parsed = extractJson(content);
	if (!parsed) {
		if (hasChinese(content)) return { phonetic: "", meaning: content.slice(0, 200), example: "" };
		return { phonetic: "", meaning: content.slice(0, 200), example: "" };
	}
	const coerced = coerceTranslateResult(parsed);
	if (coerced.meaning && !hasChinese(coerced.meaning) && hasChinese(content)) {
		coerced.meaning = content.slice(0, 200);
	}
	return coerced;
}

/** OpenCode Go 专用：自动重试多模型，直到拿到中文释义 */
async function callOpenCodeWithFallback(
	baseUrl: string,
	apiKey: string,
	preferredModel: string,
	word: string,
): Promise<TranslateResult | null> {
	const tryModels = [preferredModel, ...OPENCODE_FALLBACK_MODELS.filter((m) => m !== preferredModel)];
	for (const model of tryModels) {
		const { content, error } = await requestChatCompletions(baseUrl, apiKey, model, word);
		if (error || !content) {
			if (error?.includes("not supported") || error?.includes("Model")) continue;
			if (error) continue;
			continue;
		}
		const parsed = extractJson(content);
		if (!parsed) {
			if (hasChinese(content)) return { phonetic: "", meaning: content.slice(0, 200), example: "" };
			continue;
		}
		const coerced = coerceTranslateResult(parsed);
		if (!coerced.meaning) continue;
		if (!hasChinese(coerced.meaning)) {
			console.warn("[vocab-collector] OpenCode 模型返回非中文释义，尝试下一模型：", { model, meaning: coerced.meaning });
			continue;
		}
		return coerced;
	}
	return null;
}

async function tryCopilotTranslate(app: App, word: string): Promise<TranslateResult | null> {
	const maybePlugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins;
	const copilot = maybePlugins?.["copilot"] as unknown as Record<string, unknown> | undefined;
	if (!copilot) return null;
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
						const parsed = extractJson(stripCodeFence(out));
						if (parsed) return coerceTranslateResult(parsed);
						return { phonetic: "", meaning: out.slice(0, 200), example: "" };
					}
					if (out && typeof out === "object") return coerceTranslateResult(out);
				} catch {
					// 探测失败，继续
				}
			}
		}
	}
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
		// 忽略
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

	const provider = (settings.aiProvider as string) ?? "opencode";

	if (provider === "opencode") {
		const key = settings.customApiKey.trim();
		const base = (settings.customBaseUrl || OPENCODE_BASE_URL).trim() || OPENCODE_BASE_URL;
		if (!key) {
			new Notice("OpenCode 模式未配置 API Key，已降级到免费词典");
			const r = await freeDictionaryTranslate(clean);
			return r ?? { phonetic: "", meaning: "", example: "" };
		}
		const r = await callOpenCodeWithFallback(base, key, settings.customModel || "mimo-v2.5", clean);
		if (r && r.meaning) return r;
		const fb = await freeDictionaryTranslate(clean);
		if (fb && fb.meaning) return { ...fb, meaning: `${fb.meaning}（OpenCode 翻译失败，已用英文释义）` };
		if (r) return r;
		new Notice("OpenCode 翻译失败，请检查 Key/模型或网络，已打开手填弹窗");
		return { phonetic: "", meaning: "", example: "" };
	}

	if (provider === "copilot") {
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

	if (provider === "custom") {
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
