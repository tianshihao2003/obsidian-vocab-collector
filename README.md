# Vocab Collector — 划词秒加到词汇表

任意笔记选中英文单词/短语，右键「添加单词」直接写入设定词汇表的 Markdown 表格；Manggo 查词也能一键写入同一张表。

## 功能

- **选中即加**：命令面板 `添加单词到词汇表` + 选中后右键菜单 `添加单词`，无弹窗、无 AI，秒级写入
- **词汇表 5 列**：`单词 | 音标 | 释义 | 笔记 | 日期`，首次写入自动迁移旧 2/4/5 列表格
- **Manggo 生词本**：Manggo 查词后「添加到生词本」，单词、释义自动落表；音标优先取 Manggo 词典结果，没有则自动查有道（失败再查 Free Dictionary），`笔记` 列留空给你手写
- **自动跳转**：手动添加成功后自动打开词汇表文件；Manggo 写入不跳转、不抢焦点，只弹提示
- **设置项**：目标文件、覆盖已存在、按字母序排序、本地收词口开关/端口/访问令牌

## 行为规则

- 目标为 `frontmatter ---` 之后首个表格区，解析失败则追加新表而非覆盖
- 去重键：`trim + toLowerCase + 全角转半角 + 多空格压一`，重复时按「覆盖已存在」开关决定跳过或覆盖
- 迁移规则：
  - 旧 2 列 `| 单词 | 释义 |` → `单词 | 空 | 释义 | 空 | 空`
  - 旧 4 列 `| 单词 | 音标 | 释义 | 日期 |` → 日期前插入空「笔记」列
  - 旧 5 列 `| 单词 | 音标 | 释义 | 例句 | 日期 |` → 例句列原位保留为「笔记」
- 中译英时自动交换两列：`单词` 取英文译文、`释义` 取中文原文
- 覆盖已存在单词时，若新词条不带笔记，保留原有手写笔记
- 写入前自动备份到 `.obsidian/plugins/vocab-collector/backups/`（保留最近 30 份）；检测到表格行数异常减少会中止写入

## Manggo 插件

Manggo 侧插件源码在 `manggo-plugin/`，打包成 `.mplugin` 安装：

```bash
pnpm pack:manggo   # 生成 dist/manggo-obsidian-wordbook.mplugin
```

1. Manggo「插件管理 → 安装插件」选择 `.mplugin`（需要 Pro 授权）
2. 在生词本服务里添加「Obsidian 生词本」
3. 收词口地址默认 `http://127.0.0.1:28461/wordbook`
4. 若 Obsidian 设置里填了访问令牌，这里填同一个；留空则两边都不填

收词口只监听 `127.0.0.1`，Obsidian 必须处于运行状态。Manggo 写入时：

- `单词` = `sourceText`
- `释义` = `translatedText`（多行用「；」压成一行）
- `音标` = 词典结果第一个 `pronunciation.phonetic`；没有时自动查有道词典（失败再查 Free Dictionary），可用「自动补音标」开关关闭
- `笔记` = 留空

## 飞书多维表格（替代 Obsidian）

不想写进 Obsidian 时，用 `feishu-bridge/` 把生词直接写进飞书多维表格：

1. `npm i -g @larksuite/cli`，然后 `lark-cli auth login` 完成授权
2. 复制 `feishu-bridge/config.example.json` 为 `config.json`，填 `baseToken`、`tableId`
3. `pnpm bridge:feishu`（或双击 `start-feishu-bridge.cmd`）
4. Manggo 的收词口地址改成 `http://127.0.0.1:28462/wordbook`

写入字段为 `单词 / 音标 / 释义 / 日期`；按「单词」查重，已存在只更新释义与音标，
不动日期、笔记、分类。详见 `feishu-bridge/README.md`。

## 安装

1. `pnpm install && pnpm build`，产物 `main.js`
2. 在库 `.obsidian/plugins/` 新建 `vocab-collector`，拷入 `main.js`、`manifest.json`、`versions.json`
3. 重启 Obsidian，启用 `Vocab Collector`

### 自动拷贝

`esbuild.config.mjs` 的 `VAULT_PATHS` 已配博客 `src` 库与 B 盘 Vault，`pnpm build`/`pnpm dev` 自动拷贝。新增库改该数组。

## 验收清单

1. 选中 `Server` → 右键「添加单词」→ 词汇表追加 `| Server |  |  |  | 2026-08-31 |` 并自动跳转到该文件
2. 重复添加同一单词 → 关闭覆盖时提示已存在，开启覆盖时覆盖该行
3. 词汇表为旧 4 列 → 首次写入后变 5 列，日期仍在最后一列，笔记为空
4. 词汇表为旧 5 列（含例句）→ 例句保留在「笔记」列
5. 按字母序开启 → 多次添加后表格按单词排序
6. Manggo 查词 → 添加到生词本 → 单词/音标/释义齐全，笔记为空（音标缺失时会自动补）
7. 同一单词再次从 Manggo 写入 → 提示已存在，不重复写
8. 手动给某词写笔记，再从 Manggo 覆盖收录 → 笔记仍在
9. Obsidian 未启动时从 Manggo 写入 → Manggo 报「写入失败」
10. 端口被占用（如另开一个 Obsidian）→ Obsidian 弹「收词口启动失败」

## 开发

```bash
pnpm install
pnpm dev
pnpm build
pnpm typecheck
pnpm test        # logic / manggo / bridge / manggo-plugin
pnpm pack:manggo
```
