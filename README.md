# PocketMCP-G v3.0

免 Root 安卓手机让 **Gemini / AI Studio** 拥有类 **DeepSeek App** 全屏工作台，一键切换模型、权限与手机文件夹，并支持文件上传。Clean-Room MIT 单文件油猴脚本（`pocket-mcp-g.user.js`），默认零 Termux、零云端中转。

## v3.0 全屏工作台亮点

- **一键全屏**：悬浮 `📂` 胶囊一键进全屏，右上角随时「退出」回原生 Gemini（可选自动进全屏）。
- **左侧可展开抽屉**：多级项目文件夹树（`4 KB` 预览 / `@` 引用 / `📎` 附加）、权限预设、同步原生历史对话。
- **顶部模型切换**：模型胶囊诚实桥接原生模型菜单，找不到时引导回原生页。
- **底部大圆角输入**：DeepSeek 风输入框，权限 / 目录 / MCP 胶囊 + `📎` 文件上传（优先 `DataTransfer` 直传原生，纯文本自动兜底附加）。
- **对话流与审批**：安全 Markdown 渲染、可折叠工具调用卡片、`fs_patch` 行内红绿 Diff 审批条。

## 浏览器前提

官方安卓 Chrome 仍不支持扩展，Kiwi 已停更；请任选以下浏览器装 **Tampermonkey**：

| 浏览器 | 直连目录 | 说明 |
| :--- | :---: | :--- |
| Edge 安卓正式版 | 支持 | 扩展商店装 Tampermonkey（首选） |
| Vivaldi 8.2+ | 支持 | Chrome 商店装 Tampermonkey |
| Quetta | 支持 | 原生支持 `.user.js` / Tampermonkey |
| Firefox Android | 不支持 | 缺 `showDirectoryPicker`，需配 Termux |

## 3 步上手

1. **装脚本**：在推荐浏览器装 **Tampermonkey**，导入并启用 `pocket-mcp-g.user.js`。
2. **选目录**：打开 Gemini / AI Studio，点悬浮 `📂` 进入全屏并选择手机文件夹（建议 `Documents/pocket-mcp`）。
3. **开用**：选定权限档位即可对话或 `📎` 上传文件（刷新后若句柄失效，点胶囊重授权）。

## 3 档权限预设

- `🔒 只读`：仅自动放行只读工具，禁止自动写入。
- `🛡️ 标准（默认）`：只读自动放行，写入走审批条。
- `✋ 手批`：所有工具调用均由人工逐条审批。

> `fs_delete` 与 `shell_run` 硬编码强确认，任何档位均不自动执行。

## 可选 Termux 模式

仅 Firefox Android 或需要终端 / Git / Python 时运行（纯 Python 3 标准库）：

```bash
bash server/install_termux.sh
```

- 默认仅暴露 `Documents/pocket-mcp`（无共享存储权限时回退 `~/pocket-mcp-workspace`）。
- 监听 `127.0.0.1:3847`，随机 Token 写入 `~/.config/pocket-mcp-g/token`（`0600`）。
- `shell_run` 默认关闭，需显式 `--enable-shell` 开启。

## 安全红线

1. **勿授权整个 `DCIM`**：仅挂载专用工作子目录，隔离相册与敏感数据。
2. **写 / 删 / 命令 UI 审批**：写入需人工确认，`fs_delete` 与 `shell_run` 强制二次确认。
3. **防范外部文档 Prompt Injection**：勿盲批不可信文件诱导的写入、删除或命令。

## 验证命令

```bash
node scripts/lint_contract.mjs
node --test tests/*.mjs
python3 -B -m unittest discover -s tests -v
```

## 目录与许可

- `pocket-mcp-g.user.js`：单文件油猴客户端
- `server/`：可选 Termux MCP 服务端
- `preview/app_preview.html`：离线交互预览页
- `scripts/`、`tests/`：契约门禁与自动化单测
- `ablation/`：消融评测脚本与 [消融报告](ablation/REPORT.md)

MIT License © 2026 PocketMCP-G Contributors（见 `LICENSE`）。
