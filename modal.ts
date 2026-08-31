import { Modal, Setting } from "obsidian";
import type { App } from "obsidian";
import type { VocabEntry } from "./settings.ts";

export class VocabConfirmModal extends Modal {
	private entry: VocabEntry;
	private onConfirm: (entry: VocabEntry) => void;

	constructor(app: App, entry: VocabEntry, onConfirm: (entry: VocabEntry) => void) {
		super(app);
		this.entry = { ...entry };
		this.onConfirm = onConfirm;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("h2", { text: "确认收录单词" });
		contentEl.createEl("p", {
			text: "可在写入前修改释义、音标与例句，确认后写入词汇表。",
			attr: { style: "opacity:.7;margin-top:4px;" },
		});

		new Setting(contentEl)
			.setName("单词")
			.addText((t) =>
				t.setValue(this.entry.word).onChange((v) => {
					this.entry.word = v.trim();
				}),
			);

		new Setting(contentEl)
			.setName("音标")
			.setDesc("如 /səˈvɜːr/，留空亦可")
			.addText((t) =>
				t.setPlaceholder("/.../").setValue(this.entry.phonetic).onChange((v) => {
					this.entry.phonetic = v.trim();
				}),
			);

		new Setting(contentEl)
			.setName("释义")
			.setDesc("中文释义，多个义项用，隔开")
			.addText((t) =>
				t.setPlaceholder("服务器").setValue(this.entry.meaning).onChange((v) => {
					this.entry.meaning = v.trim();
				}),
			);

		new Setting(contentEl)
			.setName("例句")
			.setDesc("英文例句，需包含该词")
			.addTextArea((t) =>
				t.setPlaceholder("This server handles...").setValue(this.entry.example).onChange((v) => {
					this.entry.example = v.trim();
				}),
			);

		new Setting(contentEl)
			.setName("日期")
			.addText((t) =>
				t.setValue(this.entry.date).onChange((v) => {
					this.entry.date = v.trim();
				}),
			);

		const btnRow = contentEl.createDiv({ attr: { style: "display:flex;justify-content:flex-end;gap:8px;margin-top:16px;" } });
		const cancelBtn = btnRow.createEl("button", { text: "取消" });
		cancelBtn.addEventListener("click", () => this.close());
		const confirmBtn = btnRow.createEl("button", { text: "确认写入", cls: "mod-cta" });
		confirmBtn.addEventListener("click", () => {
			if (this.entry.word.trim() === "") return;
			this.close();
			this.onConfirm({ ...this.entry, word: this.entry.word.trim() });
		});
	}

	onClose() {
		this.contentEl.empty();
	}
}
