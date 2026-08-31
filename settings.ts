export type AiProvider = "copilot" | "custom" | "free";

export interface VocabCollectorSettings {
	targetFile: string;
	aiProvider: AiProvider;
	customBaseUrl: string;
	customApiKey: string;
	customModel: string;
	includePhonetic: boolean;
	includeExample: boolean;
	overwriteExisting: boolean;
	sortAlphabetically: boolean;
}

export const DEFAULT_SETTINGS: VocabCollectorSettings = {
	targetFile: "content/posts/English笔记本/日常编程英语单词积累.md",
	aiProvider: "copilot",
	customBaseUrl: "https://api.openai.com",
	customApiKey: "",
	customModel: "gpt-4o-mini",
	includePhonetic: true,
	includeExample: true,
	overwriteExisting: false,
	sortAlphabetically: false,
};

export interface VocabEntry {
	word: string;
	phonetic: string;
	meaning: string;
	example: string;
	date: string;
}
