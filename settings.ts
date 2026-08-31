export type AiProvider = "copilot" | "custom" | "free" | "opencode";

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
	aiProvider: "opencode",
	customBaseUrl: "https://opencode.ai/zen/go/v1",
	customApiKey: "",
	customModel: "mimo-v2.5",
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

export const OPENCODE_BASE_URL = "https://opencode.ai/zen/go/v1";
export const OPENCODE_FALLBACK_MODELS = ["mimo-v2.5", "glm-5", "qwen3.7-plus", "deepseek-v4-flash", "kimi-k2.5"] as const;
