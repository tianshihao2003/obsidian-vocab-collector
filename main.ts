import { Notice, Plugin, PluginSettingTab, Setting, MarkdownView, TFile, FuzzySuggestModal } from "obsidian";
import type { App } from "obsidian";
import { DEFAULT_SETTINGS, type VocabCollectorSettings, type VocabEntry } from "./settings.ts";
import { todayString, upsertTable } from "./logic.ts";
import { translateWord } from "./translate.ts";
import { VocabConfirmModal } from "./modal.ts";

export default class VocabCollectorPlugin extends Plugin {
	settings: VocabCollectorSettings = { ...DEFAULT_SETTINGS };
	private busy = false;

	async onload() {
		await this.loadSettings();

		this.addCommand({
			id: "collect-vocab",
			name: "收录单词到词汇表",
			editorCallback: () => {
				void this.handleCollect();
			},
		});

		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu, editor) => {
				const selection = editor.getSelection()?.trim() ?? "";
				if (!selection) return;
				menu.addItem((item) =>
					item
						.setTitle("📚 收录单词到词汇表")
						.setIcon("languages")
						.onClick(() => {
							void this.handleCollect(selection);
						}),
				);
			}),
		);

		this.addSettingTab(new VocabCollectorSettingTab(this.app, this));
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, (await this.loadData()) as Partial<VocabCollectorSettings>);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	private activeEditor() {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view) return null;
		if (view.getMode() === "preview") return null;
		return (view as unknown as { editor?: import("obsidian").Editor }).editor ?? null;
	}

	private async handleCollect(preselected?: string) {
		if (this.busy) {
			new Notice("正在收录中，请稍候…");
			return;
		}
		const editor = this.activeEditor();
		const raw = (preselected ?? editor?.getSelection() ?? "").trim();
		if (!raw) {
			new Notice("请先选中一个英文单词或短语");
			return;
		}
		const word = raw.replace(/\s+/g, " ").slice(0, 120);
		this.busy = true;
		try {
			new Notice(`正在翻译：${word} …`);
			const translated = await translateWord(this.app, word, this.settings);
			if (!translated.meaning) {
				new Notice("未获取到翻译，请在弹窗中手动填写释义后再写入");
			}
			const draft: VocabEntry = {
				word,
				phonetic: translated.phonetic ?? "",
				meaning: translated.meaning ?? "",
				example: translated.example ?? "",
				date: todayString(),
			};
			new VocabConfirmModal(this.app, draft, (entry) => {
				void this.writeEntry(entry);
			}).open();
		} catch (error) {
			console.error("[vocab-collector] 翻译失败：", error);
			new Notice("翻译失败，已打开手动填写弹窗");
			new VocabConfirmModal(
				this.app,
				{ word, phonetic: "", meaning: "", example: "", date: todayString() },
				(entry) => {
					void this.writeEntry(entry);
				},
			).open();
		} finally {
			this.busy = false;
		}
	}

	private async writeEntry(entry: VocabEntry) {
		const targetPath = this.settings.targetFile.trim().replace(/^\/+/, "");
		if (!targetPath) {
			new Notice("请先在设置中指定词汇表文件");
			return;
		}
		try {
			const abstractFile = this.app.vault.getAbstractFileByPath(targetPath);
			if (abstractFile instanceof TFile) {
				const holder: { outcome: "inserted" | "updated" | "skipped" | "created" } = { outcome: "inserted" };
				await this.app.vault.process(abstractFile, (data) => {
					const r = upsertTable(data, entry, {
						overwrite: this.settings.overwriteExisting,
						sortAlphabetically: this.settings.sortAlphabetically,
					});
					holder.outcome = r.result;
					return r.content;
				});
				if ((holder.outcome as string) === "skipped") new Notice(`已存在：${entry.word}（未覆盖）`);
				else if ((holder.outcome as string) === "updated") new Notice(`已更新：${entry.word}`);
				else if ((holder.outcome as string) === "created") new Notice(`已收录：${entry.word}`);
				else new Notice(`已收录：${entry.word}`);
			} else {
				const parent = targetPath.includes("/") ? targetPath.slice(0, targetPath.lastIndexOf("/")) : "";
				if (parent) {
					const folder = this.app.vault.getAbstractFileByPath(parent);
					if (!folder) await this.app.vault.createFolder(parent);
				}
				const tableResult = upsertTable("", entry, {
					overwrite: this.settings.overwriteExisting,
					sortAlphabetically: this.settings.sortAlphabetically,
				});
				const tableText = tableResult.content.trimStart();
				const fileContent = `---\ntitle: 词汇表\npublished: ${entry.date}\ntags:\n  - 单词\ndescription: 词汇积累\n---\n\n${tableText}`;
				await this.app.vault.create(targetPath, fileContent);
				new Notice(`已新建词汇表并收录：${entry.word}`);
			}
		} catch (error) {
			console.error("[vocab-collector] 写入失败：", error);
			new Notice("写入词汇表失败，请检查目标文件路径");
		}
	}
}

class TargetFileSuggestModal extends FuzzySuggestModal<string> {
	private onChooseFile: (path: string) => void;
	constructor(app: App, onChooseFile: (path: string) => void) {
		super(app);
		this.onChooseFile = onChooseFile;
	}
	getItems(): string[] {
		return this.app.vault.getMarkdownFiles().map((f) => f.path);
	}
	getItemText(item: string): string {
		return item;
	}
	onChooseItem(item: string): void {
		this.onChooseFile(item);
	}
}

class VocabCollectorSettingTab extends PluginSettingTab {
	private plugin: VocabCollectorPlugin;
	constructor(app: App, plugin: VocabCollectorPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.createEl("h2", { text: "Vocab Collector 设置" });

		new Setting(containerEl)
			.setName("词汇表文件")
			.setDesc("收录的目标 Markdown 文件（Vault 相对路径），表格将写入该文件。")
			.addText((text) => {
				text.setPlaceholder("content/posts/English笔记本/日常编程英语单词积累.md").setValue(this.plugin.settings.targetFile);
				text.onChange(async (value) => {
					this.plugin.settings.targetFile = value.trim();
					await this.plugin.saveSettings();
				});
				return text;
			})
			.addButton((btn) =>
				btn.setButtonText("浏览").onClick(() => {
					new TargetFileSuggestModal(this.app, async (path) => {
						this.plugin.settings.targetFile = path;
						await this.plugin.saveSettings();
						this.display();
					}).open();
				}),
			);

		new Setting(containerEl)
			.setName("AI 来源")
			.setDesc("opencode：专门适配你的 OpenCode Go 接口（自动多模型回退）；copilot：复用本机 Copilot；custom：任意 OpenAI 兼容接口；free：仅免费词典。")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("opencode", "OpenCode Go（推荐）")
					.addOption("copilot", "复用 Copilot 插件")
					.addOption("custom", "自定义 OpenAI 兼容接口")
					.addOption("free", "免费词典")
					.setValue(this.plugin.settings.aiProvider as string)
					.onChange(async (value) => {
						this.plugin.settings.aiProvider = value as VocabCollectorSettings["aiProvider"];
						await this.plugin.saveSettings();
						this.display();
					}),
			);

		const provider = (this.plugin.settings.aiProvider as string) ?? "opencode";
		const showCustom = provider !== "free";

		if (showCustom) {
			new Setting(containerEl)
				.setName("自定义接口地址")
				.setDesc("OpenAI 兼容 Base URL，如 https://api.openai.com 或 https://api.deepseek.com")
				.addText((text) =>
					text
						.setPlaceholder("https://api.openai.com")
						.setValue(this.plugin.settings.customBaseUrl)
						.onChange(async (value) => {
							this.plugin.settings.customBaseUrl = value.trim();
							await this.plugin.saveSettings();
						}),
				);

			new Setting(containerEl)
				.setName("自定义 API Key")
				.setDesc("留空则跳过该通道，降级到免费词典。")
				.addText((text) => {
					text.inputEl.type = "password";
					text.setPlaceholder("sk-...").setValue(this.plugin.settings.customApiKey).onChange(async (value) => {
						this.plugin.settings.customApiKey = value.trim();
						await this.plugin.saveSettings();
					});
				});

			new Setting(containerEl)
				.setName("自定义模型")
				.addText((text) =>
					text.setPlaceholder("gpt-4o-mini").setValue(this.plugin.settings.customModel).onChange(async (value) => {
						this.plugin.settings.customModel = value.trim();
						await this.plugin.saveSettings();
					}),
				);
		}

		new Setting(containerEl)
			.setName("覆盖已存在的单词")
			.setDesc("关闭时重复单词跳过写入，开启则更新释义/音标/例句。")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.overwriteExisting).onChange(async (value) => {
					this.plugin.settings.overwriteExisting = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("按字母序排序")
			.setDesc("开启后每次写入后表格按单词字母序重排，否则追加到末尾。")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.sortAlphabetically).onChange(async (value) => {
					this.plugin.settings.sortAlphabetically = value;
					await this.plugin.saveSettings();
				}),
			);
	}
}
