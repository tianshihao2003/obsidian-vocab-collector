/** Manggo 生词本请求解析与音标补全（纯逻辑，可注入网络函数）。 */

const CJK = /[㐀-鿿豈-﫿]/;
const SINGLE_WORD = /^[A-Za-z][A-Za-z'-]*$/;
const MAX_WORD_LENGTH = 120;

function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizePhonetic(value) {
	if (typeof value !== "string") return "";
	const text = value.trim();
	if (!text) return "";
	return text.startsWith("/") ? text : `/${text}/`;
}

function extractPhonetic(result) {
	if (!isRecord(result) || result.kind !== "dictionary") return "";
	const dictionary = result.dictionary;
	if (!isRecord(dictionary) || !Array.isArray(dictionary.pronunciations)) return "";
	for (const item of dictionary.pronunciations) {
		if (isRecord(item) && typeof item.phonetic === "string" && item.phonetic.trim() !== "") {
			return normalizePhonetic(item.phonetic);
		}
	}
	return "";
}

function splitLines(text) {
	return text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line !== "");
}

/**
 * @returns {{ok: true, entry: {word: string, phonetic: string, meaning: string, note: string, date: string}} | {ok: false, error: string}}
 */
export function parseWordbook(payload, date) {
	if (!isRecord(payload)) return { ok: false, error: "请求体必须是 JSON 对象" };

	const sourceText =
		typeof payload.sourceText === "string" ? payload.sourceText.trim().replace(/\s+/g, " ") : "";
	if (sourceText === "") return { ok: false, error: "缺少单词原文" };

	const translatedLines = typeof payload.translatedText === "string" ? splitLines(payload.translatedText) : [];
	const translatedText = translatedLines.join("；");

	// 中译英时 Manggo 的 sourceText 是中文、translatedText 是英文，词表要英文在前。
	const swap = translatedText !== "" && CJK.test(sourceText) && !CJK.test(translatedText);
	const word = (swap ? (translatedLines[0] ?? "") : sourceText).slice(0, MAX_WORD_LENGTH);
	if (word === "") return { ok: false, error: "缺少单词原文" };

	return {
		ok: true,
		entry: {
			word,
			phonetic: extractPhonetic(payload.translationResult),
			meaning: swap ? sourceText : translatedText,
			note: "",
			date,
		},
	};
}

export async function defaultFetchJson(url) {
	const response = await fetch(url, {
		headers: { "User-Agent": "Mozilla/5.0" },
		signal: AbortSignal.timeout(5000),
	});
	if (!response.ok) return null;
	return response.json();
}

function fromYoudao(data) {
	const word = data?.ec?.word?.[0];
	if (!word) return "";
	return normalizePhonetic(word.usphone) || normalizePhonetic(word.ukphone);
}

function fromFreeDictionary(data) {
	if (!Array.isArray(data)) return "";
	for (const entry of data) {
		const direct = normalizePhonetic(entry?.phonetic);
		if (direct) return direct;
		if (!Array.isArray(entry?.phonetics)) continue;
		for (const item of entry.phonetics) {
			const text = normalizePhonetic(item?.text);
			if (text) return text;
		}
	}
	return "";
}

async function safeFetch(fetchJson, url) {
	try {
		return await fetchJson(url);
	} catch {
		return null;
	}
}

/** 只处理单个英文单词；短语/其他语言返回空字符串。 */
export async function lookupPhonetic(word, fetchJson = defaultFetchJson) {
	const trimmed = word.trim();
	if (!SINGLE_WORD.test(trimmed)) return "";
	const query = encodeURIComponent(trimmed);

	const youdao = await safeFetch(fetchJson, `https://dict.youdao.com/jsonapi?q=${query}`);
	const youdaoPhonetic = fromYoudao(youdao);
	if (youdaoPhonetic) return youdaoPhonetic;

	const free = await safeFetch(fetchJson, `https://api.dictionaryapi.dev/api/v2/entries/en/${query}`);
	return fromFreeDictionary(free);
}

export async function enrichPhonetic(entry, fetchJson = defaultFetchJson) {
	if (entry.phonetic) return entry;
	const phonetic = await lookupPhonetic(entry.word, fetchJson);
	return phonetic ? { ...entry, phonetic } : entry;
}
