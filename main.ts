import { Notice, Plugin, PluginSettingTab, Setting, MarkdownView, TFile, FuzzySuggestModal, Platform, requestUrl } from "obsidian";
import type { App, Editor } from "obsidian";
import { DEFAULT_SETTINGS, normalizeSettings, type VocabCollectorSettings, type VocabEntry } from "./settings.ts";
import { todayString, upsertTable, type UpsertResult } from "./logic.ts";
import { WordbookBridge } from "./bridge.ts";
import { parseWordbookPayload } from "./manggo.ts";
import { lookupPhonetic } from "./phonetic.ts";

const BACKUP_DIR = ".obsidian/plugins/vocab-collector/backups";
const MAX_BACKUPS = 30;

export default class VocabCollectorPlugin extends Plugin {
	settings: VocabCollectorSettings = { ...DEFAULT_SETTINGS };
	private bridge: WordbookBridge | null = null;

	async onload() {
		await this.loadSettings();
		await this.startBridge();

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

	async onunload() {
		await this.stopBridge();
	}

	async loadSettings() {
		this.settings = normalizeSettings(await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	private activeEditor() {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view) return null;
		if (view.getMode() === "preview") return null;
		return (view as unknown as { editor?: Editor }).editor ?? null;
	}

	/** 若目标文件正打开在某个 Markdown 视图中，返回其编辑器（用于保留未保存内容）。 */
	private getOpenEditor(path: string): Editor | null {
		for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
			const view = leaf.view as MarkdownView;
			if (view.file?.path === path) {
				const editor = (view as unknown as { editor?: Editor }).editor;
				if (editor) return editor;
			}
		}
		return null;
	}

	/** 写入前把当前文件内容备份到插件目录（保留最近 MAX_BACKUPS 份）。 */
	private async backupFile(file: TFile): Promise<void> {
		try {
			const now = new Date();
			const pad = (n: number) => String(n).padStart(2, "0");
			const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
			const content = await this.app.vault.read(file);
			const bakPath = `${BACKUP_DIR}/${stamp}-${file.basename}.md`;
			await this.app.vault.adapter.write(bakPath, content);
			try {
				const list = await this.app.vault.adapter.list(BACKUP_DIR);
				const files = list.files.filter((f) => f.endsWith(".md")).sort();
				for (const f of files.slice(0, Math.max(0, files.length - MAX_BACKUPS))) {
					await this.app.vault.adapter.remove(f);
				}
			} catch {
				// 清理失败不影响主流程
			}
		} catch (e) {
			console.warn("[vocab-collector] 写入前备份失败：", e);
		}
	}

	private async openTargetFile(targetPath: string) {
		const file = this.app.vault.getAbstractFileByPath(targetPath);
		if (!(file instanceof TFile)) return;
		const leaf = this.app.workspace.getLeaf(true);
		await leaf.openFile(file, { active: true });
	}

	private targetPath(): string {
		return this.settings.targetFile.trim().replace(/^\/+/, "");
	}

	/** 用 Obsidian 的 requestUrl 绕过 CORS，查询在线词典。 */
	private async fetchJson(url: string): Promise<unknown> {
		try {
			const response = await requestUrl({ url, headers: { "User-Agent": "Mozilla/5.0" }, throw: false });
			if (response.status < 200 || response.status >= 300) return null;
			return JSON.parse(response.text);
		} catch (error) {
			console.warn("[vocab-collector] 音标查询失败：", url, error);
			return null;
		}
	}

	/** 启动（或重启）本地收词口；未启用或非桌面端时什么都不做。 */
	async startBridge(): Promise<void> {
		await this.stopBridge();
		if (!this.settings.bridgeEnabled || !Platform.isDesktopApp) return;

		const port =
			Number.isInteger(this.settings.bridgePort) && this.settings.bridgePort >= 1 && this.settings.bridgePort <= 65535
				? this.settings.bridgePort
				: DEFAULT_SETTINGS.bridgePort;
		const bridge = new WordbookBridge({
			port,
			token: this.settings.bridgeToken,
			parse: (payload) => parseWordbookPayload(payload, todayString()),
			handle: async (entry) => {
				const path = this.targetPath();
				if (!path) throw new Error("未配置词汇表文件");
				const finalEntry =
					this.settings.autoPhonetic && !entry.phonetic
						? { ...entry, phonetic: await lookupPhonetic(entry.word, (url) => this.fetchJson(url)) }
						: entry;
				const result = await this.addEntryToTable(finalEntry, path);
				if (result === "failed") throw new Error("写入词汇表失败");
				new Notice(
					result === "skipped"
						? `已存在：${finalEntry.word}（未覆盖）`
						: result === "updated"
							? `已更新：${finalEntry.word}`
							: `已添加：${finalEntry.word}`,
				);
				return result;
			},
			log: (message, error) => console.error(`[vocab-collector] ${message}`, error ?? ""),
		});

		try {
			await bridge.start();
			this.bridge = bridge;
			console.log(`[vocab-collector] 收词口已启动：127.0.0.1:${bridge.boundPort}`);
		} catch (error) {
			console.error("[vocab-collector] 收词口启动失败：", error);
			const reason = error instanceof Error ? error.message : String(error);
			new Notice(`收词口启动失败（端口 ${port}）：${reason}`);
		}
	}

	private async stopBridge(): Promise<void> {
		const bridge = this.bridge;
		if (!bridge) return;
		this.bridge = null;
		await bridge.stop();
	}

	private async addEntryToTable(
		entry: VocabEntry,
		targetPath: string,
	): Promise<"added" | "updated" | "skipped" | "refused" | "failed"> {
		const opts = {
			overwrite: this.settings.overwriteExisting,
			sortAlphabetically: this.settings.sortAlphabetically,
		};

		const abstractFile = this.app.vault.getAbstractFileByPath(targetPath);
		if (!(abstractFile instanceof TFile)) {
			// 文件不存在：新建（含表头 + 首行）
			const parent = targetPath.includes("/") ? targetPath.slice(0, targetPath.lastIndexOf("/")) : "";
			if (parent) {
				const folder = this.app.vault.getAbstractFileByPath(parent);
				if (!folder) await this.app.vault.createFolder(parent);
			}
			const tableResult = upsertTable("", entry, opts);
			const tableText = tableResult.content.trimStart();
			const fileContent = `---\ntitle: 词汇表\npublished: ${entry.date}\ntags:\n  - 单词\ndescription: 词汇积累\n---\n\n${tableText}`;
			await this.app.vault.create(targetPath, fileContent);
			return "added";
		}

		await this.backupFile(abstractFile);

		let r: UpsertResult;
		const openEditor = this.getOpenEditor(abstractFile.path);
		if (openEditor) {
			// 文件正打开：以编辑器缓冲区为源，写回后同步磁盘，避免重载丢未保存内容
			r = upsertTable(openEditor.getValue(), entry, opts);
			if (r.result === "refused") return "refused";
			openEditor.setValue(r.content);
			await this.app.vault.modify(abstractFile, r.content);
		} else {
			const holder: { r: UpsertResult } = { r: { content: "", result: "inserted" } };
			await this.app.vault.process(abstractFile, (data) => {
				holder.r = upsertTable(data, entry, opts);
				return holder.r.result === "refused" ? data : holder.r.content;
			});
			r = holder.r;
			if (r.result === "refused") return "refused";
		}

		if (r.result === "skipped") return "skipped";
		if (r.result === "updated") return "updated";
		return "added";
	}

	/** 手动划词入口：只带单词，其余列留空。 */
	private addWordToTable(
		word: string,
		targetPath: string,
	): Promise<"added" | "updated" | "skipped" | "refused" | "failed"> {
		return this.addEntryToTable({ word, phonetic: "", meaning: "", note: "", date: todayString() }, targetPath);
	}

	private async handleAddWord(preselected?: string) {
		const editor = this.activeEditor();
		const raw = (preselected ?? editor?.getSelection() ?? "").trim();
		if (!raw) {
			new Notice("请先选中一个英文单词或短语");
			return;
		}
		const word = raw.replace(/\s+/g, " ").slice(0, 120);
		if (!word) {
			new Notice("请先选中一个英文单词或短语");
			return;
		}

		const targetPath = this.settings.targetFile.trim().replace(/^\/+/, "");
		if (!targetPath) {
			new Notice("请先在设置中指定词汇表文件");
			return;
		}

		try {
			const result = await this.addWordToTable(word, targetPath);
			if (result === "refused") {
				new Notice("写入被中止：检测到表格行数异常减少，已保护原文");
				return;
			}
			if (result === "failed") {
				new Notice("写入词汇表失败，请检查目标文件路径");
				return;
			}
			if (result === "skipped") {
				new Notice(`已存在：${word}（未覆盖）`);
				return;
			}
			if (result === "updated") {
				new Notice(`已更新：${word}`);
				if (this.settings.openAfterAdd) await this.openTargetFile(targetPath);
				return;
			}
			new Notice(`已添加：${word}`);
			if (this.settings.openAfterAdd) await this.openTargetFile(targetPath);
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
		containerEl.createEl("p", {
			text: "右键选中单词 → “添加单词” 直接写入词汇表，无需 AI，释义与音标留空由你后续补充。每次写入前自动备份，检测到行数异常会中止写入。",
			attr: { style: "opacity:.75;margin-bottom:12px;" },
		});

		new Setting(containerEl)
			.setName("词汇表文件")
			.setDesc("添加单词的目标 Markdown 文件（Vault 相对路径），表格将写入该文件。")
			.addText((text) => {
				text.setPlaceholder("content/文章/English笔记本/日常编程英语单词积累.md").setValue(this.plugin.settings.targetFile);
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
			.setName("添加后跳转到词汇表")
			.setDesc("开启时添加成功后自动在新标签页打开词汇表文件，关闭则留在当前笔记。默认开启。")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.openAfterAdd).onChange(async (value) => {
					this.plugin.settings.openAfterAdd = value;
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

		new Setting(containerEl)
			.setName("启用本地收词口")
			.setDesc("开启后 Manggo 生词本可通过 127.0.0.1 写入词汇表；修改后立即生效。")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.bridgeEnabled).onChange(async (value) => {
					this.plugin.settings.bridgeEnabled = value;
					await this.plugin.saveSettings();
					await this.plugin.startBridge();
				}),
			);

		new Setting(containerEl)
			.setName("收词口端口")
			.setDesc("默认 28461，只监听 127.0.0.1；失焦后生效。")
			.addText((text) => {
				text.inputEl.type = "number";
				text.inputEl.min = "1";
				text.inputEl.max = "65535";
				text.setValue(String(this.plugin.settings.bridgePort));
				text.onChange(async (value) => {
					const port = Number(value);
					if (!Number.isInteger(port) || port < 1 || port > 65535) return;
					this.plugin.settings.bridgePort = port;
					await this.plugin.saveSettings();
				});
				text.inputEl.addEventListener("blur", () => {
					void this.plugin.startBridge();
				});
			});

		new Setting(containerEl)
			.setName("访问令牌")
			.setDesc("留空表示不鉴权；非空时 Manggo 插件需填相同令牌。失焦后生效。")
			.addText((text) => {
				text.inputEl.type = "password";
				text.setPlaceholder("留空表示不鉴权");
				text.setValue(this.plugin.settings.bridgeToken);
				text.onChange(async (value) => {
					this.plugin.settings.bridgeToken = value.trim();
					await this.plugin.saveSettings();
				});
				text.inputEl.addEventListener("blur", () => {
					void this.plugin.startBridge();
				});
			});

		new Setting(containerEl)
			.setName("自动补音标")
			.setDesc("Manggo 写入且没带音标时，自动查有道词典（失败再查 Free Dictionary）；关闭则音标留空。")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.autoPhonetic).onChange(async (value) => {
					this.plugin.settings.autoPhonetic = value;
					await this.plugin.saveSettings();
				}),
			);
	}
}