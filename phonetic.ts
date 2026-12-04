/** 音标补全：Manggo 只传文本译文时，按单词查在线词典。纯逻辑，网络用注入的 fetchJson。 */

export type JsonFetcher = (url: string) => Promise<unknown>;

const SINGLE_WORD = /^[A-Za-z][A-Za-z'-]*$/;

export function normalizePhonetic(value: unknown): string {
	if (typeof value !== "string") return "";
	const text = value.trim();
	if (!text) return "";
	return text.startsWith("/") ? text : `/${text}/`;
}

function fromYoudao(data: unknown): string {
	const word = (data as { ec?: { word?: Array<Record<string, unknown>> } })?.ec?.word?.[0];
	if (!word) return "";
	return normalizePhonetic(word.usphone) || normalizePhonetic(word.ukphone);
}

function fromFreeDictionary(data: unknown): string {
	if (!Array.isArray(data)) return "";
	for (const entry of data as Array<Record<string, unknown>>) {
		const direct = normalizePhonetic(entry.phonetic);
		if (direct) return direct;
		const phonetics = entry.phonetics;
		if (!Array.isArray(phonetics)) continue;
		for (const item of phonetics as Array<Record<string, unknown>>) {
			const text = normalizePhonetic(item.text);
			if (text) return text;
		}
	}
	return "";
}

async function safeFetch(fetchJson: JsonFetcher, url: string): Promise<unknown> {
	try {
		return await fetchJson(url);
	} catch {
		return null;
	}
}

/** 只处理单个英文单词；短语/其他语言直接返回空字符串。 */
export async function lookupPhonetic(word: string, fetchJson: JsonFetcher): Promise<string> {
	const trimmed = word.trim();
	if (!SINGLE_WORD.test(trimmed)) return "";
	const query = encodeURIComponent(trimmed);

	const youdao = await safeFetch(fetchJson, `https://dict.youdao.com/jsonapi?q=${query}`);
	const fromYoudaoValue = fromYoudao(youdao);
	if (fromYoudaoValue) return fromYoudaoValue;

	const free = await safeFetch(fetchJson, `https://api.dictionaryapi.dev/api/v2/entries/en/${query}`);
	return fromFreeDictionary(free);
}
