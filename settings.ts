export type AiProvider = "copilot" | "custom" | "free" | "opencode";

export interface VocabCollectorSettings {
	targetFile: string;
	aiProvider: AiProvider;
	customBaseUrl: string;
	customApiKey: string;
	customModel: string;
	includePhonetic: boolean;
	overwriteExisting: boolean;
	sortAlphabetically: boolean;
}

export const DEFAULT_SETTINGS: VocabCollectorSettings = {
	targetFile: "content/posts/English笔记本/日常编程英语单词积累.md",
	aiProvider: "opencode",
	customBaseUrl: "https://opencode.ai/zen/go/v1",
	customApiKey: "",
	customModel: "glm-5",
	includePhonetic: true,
	overwriteExisting: false,
	sortAlphabetically: false,
};

export interface VocabEntry {
	word: string;
	phonetic: string;
	meaning: string;
	date: string;
}

export const OPENCODE_BASE_URL = "https://opencode.ai/zen/go/v1";
export const OPENCODE_DEFAULT_MODEL = "glm-5";
