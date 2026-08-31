import { Notice, Plugin, PluginSettingTab, Setting, MarkdownView, TFile, FuzzySuggestModal } from "obsidian";
import type { App } from "obsidian";
import { DEFAULT_SETTINGS, type VocabCollectorSettings, type VocabEntry } from "./settings.ts";
import { todayString, upsertTable } from "./logic.ts";

export default class VocabCollectorPlugin extends Plugin {
	settings: VocabCollectorSettings = { ...DEFAULT_SETTINGS };

	async onload() {
		await this.loadSettings();

		this.addCommand({
			id: "collect-vocab",
			name: "添加单词到词汇表",
			editorCallback: () => {
				void this.handleAddWord();
			},
		});

		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu, editor) => {
				const selection = editor.getSelection()?.trim() ?? "";
				if (!selection) return;
				menu.addItem((item) =>
					item
						.setTitle("添加单词")
						.setIcon("languages")
						.onClick(() => {
							void this.handleAddWord(selection);
						}),
				);
			}),
		);

		this.addSettingTab(new VocabCollectorSettingTab(this.app, this));
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, (await this.loadData()) as Partial<VocabCollectorSettings>);
		if ((this.settings as unknown as Record<string, unknown>).aiProvider !== undefined) {
			const { aiProvider: _aiProvider, customBaseUrl: _b, customApiKey: _k, customModel: _m, includePhonetic: _p, ...rest } =
				this.settings as unknown as Record<string, unknown>;
			void _aiProvider;
			void _b;
			void _k;
			void _m;
			void _p;
			this.settings = { ...(rest as unknown as VocabCollectorSettings), ...DEFAULT_SETTINGS, targetFile: (rest.targetFile as string) ?? DEFAULT_SETTINGS.targetFile, overwriteExisting: (rest.overwriteExisting as boolean) ?? DEFAULT_SETTINGS.overwriteExisting, sortAlphabetically: (rest.sortAlphabetically as boolean) ?? DEFAULT_SETTINGS.sortAlphabetically };
			// 保留用户已有的 targetFile 等，其余回退到 DEFAULT；ai 相关字段直接丢弃
			const raw = rest as Partial<VocabCollectorSettings>;
			this.settings.targetFile = (raw.targetFile as string) ?? DEFAULT_SETTINGS.targetFile;
			this.settings.overwriteExisting = raw.overwriteExisting ?? DEFAULT_SETTINGS.overwriteExisting;
			this.settings.sortAlphabetically = raw.sortAlphabetically ?? DEFAULT_SETTINGS.sortAlphabetically;
			await this.saveData(this.settings);
		}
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

	private async handleAddWord(preselected?: string) {
		const editor = this.activeEditor();
		const raw = (preselected ?? editor?.getSelection() ?? "").trim();
		if (!raw) {
			new Notice("请先选中一个英文单词或短语");
			return;
		}
		const word = raw.replace(/\s+/g, " ").slice(0, 120);
		const entry: VocabEntry = {
			word,
			phonetic: "",
			meaning: "",
			date: todayString(),
		};

		const targetPath = this.settings.targetFile.trim().replace(/^\/+/, "");
		if (!targetPath) {
			new Notice("请先在设置中指定词汇表文件");
			return;
		}

		try {
			const abstractFile = this.app.vault.getAbstractFileByPath(targetPath);
			let outcome: "inserted" | "updated" | "skipped" | "created" = "inserted";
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
				outcome = holder.outcome;
				if ((outcome as string) === "skipped") {
					new Notice(`已存在：${word}（未覆盖）`);
				} else if ((outcome as string) === "updated") {
					new Notice(`已更新：${word}`);
				} else {
					new Notice(`已添加：${word}`);
				}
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
				new Notice(`已新建词汇表并添加：${word}`);
				outcome = "created";
			}

			if ((outcome as string) === "skipped") return;
			await this.openTargetFile(targetPath);
		} catch (error) {
			console.error("[vocab-collector] 写入失败：", error);
			new Notice("写入词汇表失败，请检查目标文件路径");
		}
	}

	private async openTargetFile(targetPath: string) {
		const file = this.app.vault.getAbstractFileByPath(targetPath);
		if (!(file instanceof TFile)) return;
		const leaf = this.app.workspace.getLeaf(false);
		await leaf.openFile(file, { active: true });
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
		containerEl.createEl("p", {
			text: "右键选中单词 → “添加单词” 直接写入词汇表，无需 AI，释义与音标留空由你后续补充。完成后自动跳转到词汇表文件。",
			attr: { style: "opacity:.75;margin-bottom:12px;" },
		});

		new Setting(containerEl)
			.setName("词汇表文件")
			.setDesc("添加单词的目标 Markdown 文件（Vault 相对路径），表格将写入该文件。")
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
			.setName("覆盖已存在的单词")
			.setDesc("关闭时重复单词跳过写入，开启则覆盖该行。")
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
