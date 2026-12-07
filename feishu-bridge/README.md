# 飞书生词本收词桥

Manggo 生词本 → 本地 HTTP 桥 → 官方 `lark-cli` → 飞书多维表格。

```
Manggo 插件
   │ POST http://127.0.0.1:28462/wordbook
   ▼
feishu-bridge（本目录，Node，无第三方依赖）
   │ lark-cli base +record-list / +record-batch-create / +record-batch-update
   ▼
多维表格「manggo生词本」
```

## 前置

```bash
npm i -g @larksuite/cli
lark-cli auth login          # 或按 CLI 提示完成授权
lark-cli whoami              # 确认身份与 token 可用
```

## 配置

复制 `config.example.json` 为 `config.json`（已被 gitignore）：

```json
{
  "port": 28462,
  "token": "",
  "baseToken": "多维表格的 base token",
  "tableId": "tbl 开头的 table id",
  "cliPath": "",
  "autoPhonetic": true
}
```

- `baseToken`：知识库里的多维表格，可用
  `lark-cli wiki +node-get --node-token <wiki 链接>` 取返回的 `obj_token`
- `tableId`：链接里的 `table=tbl...`
- `token`：留空表示不鉴权；非空时 Manggo 侧要填同一个
- `cliPath`：留空则用 `%APPDATA%\npm\node_modules\@larksuite\cli\scripts\run.js`
- `autoPhonetic`：缺音标时查有道 → Free Dictionary

## 启动

```bash
pnpm bridge:feishu
# 或双击仓库根目录的 start-feishu-bridge.cmd
```

启动后访问 `http://127.0.0.1:28462/wordbook`。

## Windows 登录自启

计划任务（`scripts/register-feishu-bridge-task.ps1`）需要管理员权限；普通权限下用「启动」文件夹：

1. 把 `start-feishu-bridge-hidden.vbs` 的快捷方式放进 `shell:startup`
2. 登录后自动后台运行，无窗口
3. 日志：`feishu-bridge/bridge.log`
4. 停止：任务管理器结束监听 28462 的 `node.exe`，或删除启动文件夹里的快捷方式

## 接到 Manggo

Manggo 生词本服务的「收词口地址」改成：

```text
http://127.0.0.1:28462/wordbook
```

注意：Obsidian 插件的收词口在 `28461`，两个桥不要同时指向一个端口。

## 写入规则

- 字段：`单词`、`音标`、`释义`、`日期`
- 中译英自动交换：英文进 `单词`，中文进 `释义`
- 按「单词」精确查重：
  - 已存在 → 只更新 `释义` 和 `音标`，**不动** `日期`、`笔记`、`分类`
  - 不存在 → 新建，日期填当天
- 音标只对单个英文单词查询；短语留空

## 手动测试

```bash
python -c "import json;json.dump({'sourceText':'bridge','translatedText':'桥接'},open('payload.json','w',encoding='utf-8'),ensure_ascii=False)"
curl -X POST http://127.0.0.1:28462/wordbook \
  -H "Content-Type: application/json; charset=utf-8" \
  --data-binary @payload.json
```

Windows 终端直接 `-d '{"translatedText":"中文"}'` 可能因代码页把中文发成乱码，
用 UTF-8 文件 + `--data-binary` 最稳。
