# PocketMCP-G v2.0

免 Root 安卓手机让 **Gemini / AI Studio** 直接管理本机文件，默认零 Termux、零云端中转。
Clean-Room MIT 原创实现，单文件油猴脚本（`pocket-mcp-g.user.js`）。

## 浏览器前提

官方安卓 Chrome 仍不支持扩展插件，Kiwi 已停更。
请任选以下浏览器并安装 **Tampermonkey**：

| 浏览器 | 直连手机文件夹 | 说明 |
| :--- | :---: | :--- |
| Edge 安卓正式版 | 支持 | 扩展商店装 Tampermonkey（首选） |
| Vivaldi 8.2+ | 支持 | Chrome 商店装 Tampermonkey |
| Quetta | 支持 | 原生支持 `.user.js` / Tampermonkey |
| Firefox Android | 不支持 | 缺 `showDirectoryPicker`，需配 Termux |

## 3 步上手

1. **装脚本**
   在推荐浏览器装 **Tampermonkey**，导入并启用 `pocket-mcp-g.user.js`。
2. **选目录**
   打开 Gemini / AI Studio，点悬浮 **`📂`** 胶囊 → **「选择手机文件夹」**（建议 `Documents/pocket-mcp`）。
3. **开始管理**
   点快捷任务胶囊或 **「开始让 Gemini 管理」**，按卡片审批后自动回传结果。

> 刷新页面后若句柄失效，点胶囊一键重新授权。
> 离线体验交互：`python3 -m http.server 8080` 后打开 `preview/app_preview.html`。

## 可选 Termux 模式

仅在用 Firefox Android 或需要终端 / Git / Python 时运行（纯 Python 3 标准库）：

```bash
bash server/install_termux.sh
```

- 默认仅暴露 `Documents/pocket-mcp`（未授权共享存储时回退 `~/pocket-mcp-workspace`）。
- 监听 `127.0.0.1:3847`，随机 Token 写入 `~/.config/pocket-mcp-g/token`（`0600`）。
- `shell_run` 默认关闭，需显式 `--enable-shell` 开启。

## 安全红线

1. **勿授权整个 `DCIM`**
   仅挂载专用工作子目录，隔离相册与敏感数据。
2. **写 / 删 / 命令靠 UI 审批**
   写入需人工确认，`fs_delete` 与 `shell_run` 强制二次确认。
3. **防范外部文档 Prompt Injection**
   勿盲批不可信文件诱导的写入、删除或命令。

> 工具参数与 JSON-RPC 契约由 `TOOL_DEF` 与 `scripts/lint_contract.mjs` 机械保证。

## 验证命令

```bash
node scripts/lint_contract.mjs
node --test tests/test_v2_script.mjs
python3 -B -m unittest -v tests/test_v2_server.py
```

消融盘点与协议探针：

```bash
node ablation/inventory_and_eval.mjs --v1 <v1_dir> --v2 .
```

## 目录与许可

- `pocket-mcp-g.user.js`：油猴客户端
- `server/`：可选 Termux MCP 服务端
- `preview/app_preview.html`：`390×844` 预览页
- `ablation/inventory_and_eval.mjs`：消融评测脚本
- `scripts/`、`tests/`：契约检查与单测

MIT License © 2026 PocketMCP-G Contributors（见 `LICENSE`）。
