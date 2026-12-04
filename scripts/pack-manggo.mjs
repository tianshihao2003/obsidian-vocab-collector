/** 把 manggo-plugin/ 打成 .mplugin（zip，根目录只放清单与入口）。 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

const FILES = ["manggo.plugin.json", "main.js"];
const OUT = join("dist", "manggo-obsidian-wordbook.mplugin");
const ZIP = OUT.replace(/\.mplugin$/, ".zip");

for (const file of FILES) {
	const path = join("manggo-plugin", file);
	if (!existsSync(path)) throw new Error(`缺少 ${path}`);
}

mkdirSync("dist", { recursive: true });
rmSync(ZIP, { force: true });
rmSync(OUT, { force: true });

const win = (path) => path.replace(/\//g, "\\");
const sources = FILES.map((file) => `'${win(join("manggo-plugin", file))}'`).join(",");

execFileSync(
	"powershell",
	["-NoProfile", "-Command", `Compress-Archive -Path ${sources} -DestinationPath '${win(ZIP)}' -Force`],
	{ stdio: "inherit" },
);

renameSync(ZIP, OUT);
console.log(`[pack-manggo] 已生成 ${OUT}`);
