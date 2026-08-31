# Vocab Collector — 划词收录到词汇表

任意笔记选中英文单词/短语，一键收录到设定词汇表的 Markdown 表格，中文释义/音标/例句由 AI 自动翻译，弹窗确认后写入。

## 功能

- **划词收录**：命令面板 `收录单词到词汇表` + 选中后右键菜单 `📚 收录单词到词汇表`
- **AI 翻译三级降级**：`复用 Copilot 插件`（默认，零配置）→ `自定义 OpenAI 兼容接口`（DeepSeek/OpenAI/自建网关）→ `免费词典`（无中文释义时可手填）
- **词汇表 5 列**：`单词 | 音标 | 释义 | 例句 | 日期`，首次写入自动将旧 2 列/空表头迁移，去重按单词归一化
- **弹窗确认**：可编辑单词/音标/释义/例句/日期，确认后写入，未翻译成功也可手填
- **设置项**：目标文件、AI 来源、自定义 BaseUrl/Key/Model、覆盖已存在、按字母序排序

## 行为规则

- 目标为 `frontmatter ---` 之后首个表格区，解析失败则追加新表而非覆盖
- 去重键：`trim + toLowerCase + 全角转半角 + 多空格压一`，重复时按「覆盖已存在」开关决定跳过或更新
- 旧 2 列 `| 单词 | 释义 |` 自动迁移为 5 列，存量释义保留
- AI 超时/失败不阻断，弹窗仍可手填写入

## 安装

1. `pnpm install && pnpm build`，产物 `main.js`
2. 在库 `.obsidian/plugins/` 新建 `vocab-collector`，拷入 `main.js`、`manifest.json`、`versions.json`
3. 重启 Obsidian，启用 `Vocab Collector`

### 自动拷贝

`esbuild.config.mjs` 的 `VAULT_PATHS` 已配 `src` 库，`pnpm build`/`pnpm dev` 自动拷贝。新增库改该数组。

## 验收清单

1. 选中 `Server` → 右键收录 → 弹窗显示释义 `服务器` → 确认 → 词汇表追加 `| Server | ... | 服务器 | ... | 2026-08-31 |`
2. 重复收录同一单词 → 关闭覆盖时提示已存在，开启覆盖时更新释义
3. 词汇表为旧 2 列空表头 → 首次收录后表头变为 5 列，存量行补空列
4. 未装 Copilot 且未配 Key → 用免费词典兜底，弹窗可手填
5. 按字母序开启 → 多次收录后表格按单词排序

## 开发

```bash
pnpm install
pnpm dev
pnpm build
pnpm typecheck
pnpm test
```
