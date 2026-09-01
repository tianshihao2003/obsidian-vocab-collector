/** 纯逻辑模块：表格解析、迁移、去重与插入，不依赖 Obsidian API。 */
import type { VocabEntry } from "./settings.ts";

export const CANONICAL_HEADER = ["单词", "音标", "释义", "日期"];
export const CANONICAL_SEPARATOR = "| --- | --- | --- | --- |";
export const CANONICAL_HEADER_LINE = `| ${CANONICAL_HEADER.join(" | ")} |`;

export function todayString(): string {
	const d = new Date();
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function normalizeWord(word: string): string {
	let s = word.trim().toLowerCase();
	s = s.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
	s = s.replace(/\u3000/g, " ");
	s = s.replace(/\s+/g, " ");
	return s;
}

export function isTableRow(line: string): boolean {
	return /^\s*\|.*\|\s*$/.test(line);
}

export function isSeparatorRow(line: string): boolean {
	if (!isTableRow(line)) return false;
	const inner = line.replace(/\s/g, "").replace(/\|/g, "");
	if (inner.length === 0) return false;
	return /^[:\-]+$/.test(inner) && inner.includes("-");
}

export function parseCells(line: string): string[] {
	let t = line.trim();
	if (t.startsWith("|")) t = t.slice(1);
	if (t.endsWith("|")) t = t.slice(0, -1);
	return t.split("|").map((c) => c.replace(/\\\|/g, "|").trim());
}

export function escapeCell(value: string): string {
	return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

export function buildRow(cells: string[]): string {
	return `| ${cells.map(escapeCell).join(" | ")} |`;
}

export interface TableRange {
	start: number;
	end: number;
}

export function findTableRange(lines: string[], fromIndex: number): TableRange | null {
	for (let i = fromIndex; i < lines.length - 1; i++) {
		if (isTableRow(lines[i]) && isSeparatorRow(lines[i + 1])) {
			let j = i + 2;
			while (j < lines.length && isTableRow(lines[j])) j++;
			return { start: i, end: j - 1 };
		}
	}
	return null;
}

function findFrontmatterEnd(lines: string[]): number {
	if (lines[0]?.trim() !== "---") return 0;
	for (let i = 1; i < lines.length; i++) {
		if (lines[i].trim() === "---") return i + 1;
	}
	return 0;
}

function isEmptyHeader(cells: string[]): boolean {
	return cells.every((c) => c.trim() === "");
}

export interface UpsertOptions {
	overwrite: boolean;
	sortAlphabetically: boolean;
}

export type UpsertResultLabel = "inserted" | "updated" | "skipped" | "created" | "refused";

export interface UpsertResult {
	content: string;
	result: UpsertResultLabel;
	reason?: string;
}

/** 统计表格数据行数（表头 + 分隔行之后连续的表行）。 */
export function countDataRows(lines: string[], headerIndex: number): number {
	let n = 0;
	for (let r = headerIndex + 2; r < lines.length; r++) {
		if (isTableRow(lines[r])) n++;
		else break;
	}
	return n;
}

export function upsertTable(content: string, entry: VocabEntry, options: UpsertOptions): UpsertResult {
	const normalized = content.replace(/\r\n/g, "\n");
	const lines = normalized.split("\n");
	const frontmatterEnd = findFrontmatterEnd(lines);
	const range = findTableRange(lines, frontmatterEnd);

	const newRowCells = [entry.word, entry.phonetic, entry.meaning, entry.date];
	const newRow = buildRow(newRowCells);

	if (!range) {
		const prefix = normalized.endsWith("\n") ? normalized : `${normalized}\n`;
		const needsGap = prefix.trimEnd().length > 0 && !prefix.endsWith("\n\n") ? "\n" : "";
		const header = CANONICAL_HEADER_LINE;
		const sep = CANONICAL_SEPARATOR;
		const created = `${prefix}${needsGap}${header}\n${sep}\n${newRow}\n`;
		return { content: created, result: "created" };
	}

	const inputRows = range.end - (range.start + 2) + 1;
	const headerCells = parseCells(lines[range.start]);
	const needsMigration =
		headerCells.length !== CANONICAL_HEADER.length ||
		isEmptyHeader(headerCells) ||
		headerCells.join("|") !== CANONICAL_HEADER.join("|");

	const workingLines = [...lines];
	if (needsMigration) {
		workingLines[range.start] = CANONICAL_HEADER_LINE;
		workingLines[range.start + 1] = CANONICAL_SEPARATOR;
		for (let r = range.start + 2; r <= range.end; r++) {
			const cells = parseCells(workingLines[r]);
			let migrated: string[];
			if (cells.length === 2) {
				migrated = [cells[0], "", cells[1], ""];
			} else if (cells.length === 5) {
				// 旧 5 列（含例句）的第四列丢弃
				migrated = [cells[0], cells[1], cells[2], cells[4]];
			} else if (cells.length < CANONICAL_HEADER.length) {
				migrated = [...cells];
				while (migrated.length < CANONICAL_HEADER.length) migrated.push("");
			} else if (cells.length > CANONICAL_HEADER.length) {
				migrated = cells.slice(0, CANONICAL_HEADER.length);
			} else {
				migrated = cells;
			}
			// 兜底：若第四列看起来像英文例句（无中文且较长），当作日期错位，丢弃该列
			if (migrated.length === 4 && migrated[3] && !/[\u4e00-\u9fff]/.test(migrated[3]) && migrated[3].length > 12) {
				migrated = [migrated[0], migrated[1], migrated[2], ""];
			}
			workingLines[r] = buildRow(migrated);
		}
	}

	const targetNorm = normalizeWord(entry.word);
	let duplicateIndex = -1;
	for (let r = range.start + 2; r <= range.end; r++) {
		const cells = parseCells(workingLines[r]);
		if (normalizeWord(cells[0] ?? "") === targetNorm) {
			duplicateIndex = r;
			break;
		}
	}

	if (duplicateIndex !== -1) {
		if (!options.overwrite) {
			return { content: workingLines.join("\n"), result: "skipped" };
		}
		workingLines[duplicateIndex] = newRow;
		if (options.sortAlphabetically) {
			const dataRows = workingLines.slice(range.start + 2, range.end + 1);
			dataRows.sort((a, b) => {
				const wa = normalizeWord(parseCells(a)[0] ?? "");
				const wb = normalizeWord(parseCells(b)[0] ?? "");
				return wa.localeCompare(wb, "en");
			});
			workingLines.splice(range.start + 2, dataRows.length, ...dataRows);
		}
		if (countDataRows(workingLines, range.start) < inputRows) {
			return {
				content: lines.join("\n"),
				result: "refused",
				reason: `检测到表格行数异常减少（${inputRows} → ${countDataRows(workingLines, range.start)}），已中止写入以防数据丢失`,
			};
		}
		return { content: workingLines.join("\n"), result: "updated" };
	}

	if (options.sortAlphabetically) {
		const dataRows = workingLines.slice(range.start + 2, range.end + 1);
		dataRows.push(newRow);
		dataRows.sort((a, b) => {
			const wa = normalizeWord(parseCells(a)[0] ?? "");
			const wb = normalizeWord(parseCells(b)[0] ?? "");
			return wa.localeCompare(wb, "en");
		});
		workingLines.splice(range.start + 2, dataRows.length, ...dataRows);
	} else {
		workingLines.splice(range.end + 1, 0, newRow);
	}

	if (countDataRows(workingLines, range.start) < inputRows) {
		return {
			content: lines.join("\n"),
			result: "refused",
			reason: `检测到表格行数异常减少（${inputRows} → ${countDataRows(workingLines, range.start)}），已中止写入以防数据丢失`,
		};
	}
	return { content: workingLines.join("\n"), result: "inserted" };
}