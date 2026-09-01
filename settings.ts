export interface VocabCollectorSettings {
	targetFile: string;
	overwriteExisting: boolean;
	sortAlphabetically: boolean;
	openAfterAdd: boolean;
}

export const DEFAULT_SETTINGS: VocabCollectorSettings = {
	targetFile: "content/posts/English笔记本/日常编程英语单词积累.md",
	overwriteExisting: false,
	sortAlphabetically: false,
	openAfterAdd: true,
};

export interface VocabEntry {
	word: string;
	phonetic: string;
	meaning: string;
	date: string;
}
