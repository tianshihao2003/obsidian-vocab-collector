/** Manggo 生词本请求解析：纯逻辑，不依赖 Obsidian API。 */
import type { VocabEntry } from "./settings.ts";

export type ParseWordbookResult = { ok: true; entry: VocabEntry } | { ok: false; error: string };

const MAX_WORD_LENGTH = 120;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Manggo 词典结果里取第一个非空音标；普通翻译或缺失时返回空字符串。 */
function extractPhonetic(result: unknown): string {
	if (!isRecord(result) || result.kind !== "dictionary") return "";
	const dictionary = result.dictionary;
	if (!isRecord(dictionary)) return "";
	const pronunciations = dictionary.pronunciations;
	if (!Array.isArray(pronunciations)) return "";
	for (const item of pronunciations) {
		if (isRecord(item) && typeof item.phonetic === "string" && item.phonetic.trim() !== "") {
			return item.phonetic.trim();
		}
	}
	return "";
}

/** 表格单元格不能换行：按行拆分、去空行、用「；」连接。 */
function joinLines(text: string): string {
	return text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line !== "")
		.join("；");
}

export function parseWordbookPayload(payload: unknown, date: string): ParseWordbookResult {
	if (!isRecord(payload)) return { ok: false, error: "请求体必须是 JSON 对象" };

	const sourceText =
		typeof payload.sourceText === "string" ? payload.sourceText.trim().replace(/\s+/g, " ") : "";
	const word = sourceText.slice(0, MAX_WORD_LENGTH);
	if (word === "") return { ok: false, error: "缺少单词原文" };

	const meaning = typeof payload.translatedText === "string" ? joinLines(payload.translatedText) : "";

	return {
		ok: true,
		entry: {
			word,
			phonetic: extractPhonetic(payload.translationResult),
			meaning,
			note: "",
			date,
		},
	};
}
