export interface VocabCollectorSettings {
	targetFile: string;
	overwriteExisting: boolean;
	sortAlphabetically: boolean;
	openAfterAdd: boolean;
	bridgeEnabled: boolean;
	bridgePort: number;
	bridgeToken: string;
	autoPhonetic: boolean;
}

export const DEFAULT_SETTINGS: VocabCollectorSettings = {
	targetFile: "content/文章/English笔记本/日常编程英语单词积累.md",
	overwriteExisting: false,
	sortAlphabetically: false,
	openAfterAdd: true,
	bridgeEnabled: true,
	bridgePort: 28461,
	bridgeToken: "",
	autoPhonetic: true,
};

/** 只接受已知字段的合法值；缺失/非法字段保留默认值（不会被 undefined 覆盖）。 */
export function normalizeSettings(data: unknown): VocabCollectorSettings {
	const settings = { ...DEFAULT_SETTINGS };
	if (!data || typeof data !== "object" || Array.isArray(data)) return settings;

	const record = data as Record<string, unknown>;
	if (typeof record.targetFile === "string") settings.targetFile = record.targetFile;
	if (typeof record.overwriteExisting === "boolean") settings.overwriteExisting = record.overwriteExisting;
	if (typeof record.sortAlphabetically === "boolean") settings.sortAlphabetically = record.sortAlphabetically;
	if (typeof record.openAfterAdd === "boolean") settings.openAfterAdd = record.openAfterAdd;
	if (typeof record.bridgeEnabled === "boolean") settings.bridgeEnabled = record.bridgeEnabled;
	if (
		typeof record.bridgePort === "number" &&
		Number.isInteger(record.bridgePort) &&
		record.bridgePort >= 1 &&
		record.bridgePort <= 65535
	) {
		settings.bridgePort = record.bridgePort;
	}
	if (typeof record.bridgeToken === "string") settings.bridgeToken = record.bridgeToken;
	if (typeof record.autoPhonetic === "boolean") settings.autoPhonetic = record.autoPhonetic;
	return settings;
}

export interface VocabEntry {
	word: string;
	phonetic: string;
	meaning: string;
	note: string;
	date: string;
}
