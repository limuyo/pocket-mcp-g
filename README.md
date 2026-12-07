# PocketMCP-G v5.4.0

免 Root 安卓在 Gemini / AI Studio **管理本机文件 + 后台副屏控 App**（Clean-Room MIT 适配 [agent-vscreen](https://github.com/kilolonion/agent-vscreen)）。单文件 `pocket-mcp-g.user.js`，零 Termux 直连目录；零 SVG 静谧黑白 UI + 可折叠 Gemini `<model-thoughts>` 思考过程；并行 `fs_list`/`fs_search`（BrowserFS 并发池 + Termux `os.scandir`）与单轮多调用批处理，默认 `autoSend` 连发（`▶`/`📤` 兜底）。

## 浏览器前提

安卓 Chrome 不支持扩展，请装 **Tampermonkey**：

| 浏览器 | 直连目录 | 说明 |
| :--- | :---: | :--- |
| Edge 安卓 | 支持 | 商店装 Tampermonkey（首选） |
| Vivaldi 8.2+ | 支持 | Chrome 商店装 Tampermonkey |
| Quetta | 支持 | 原生 `.user.js` / Tampermonkey |
| Firefox | 不支持 | 缺 `showDirectoryPicker`，需 Termux |

## 3 步上手

1. 装 **Tampermonkey**，导入 `pocket-mcp-g.user.js`（含 `@updateURL`/`@downloadURL`，支持 **设置 › 检查更新**）。
2. 打开 Gemini / AI Studio，点悬浮 `📂` 连目录或副屏。
3. 直接对话读写文件/控副屏，按需点 `▶ 运行` / `📤 发送`。

## Phone Use（Agent-VScreen 后台副屏）

装 [Agent-VScreen](https://github.com/kilolonion/agent-vscreen)（Android 11+，Shizuku）→ **接入 › 新建接入** 复制 `avc_...` → 侧栏 `📱 副屏` 兑换，截图自动附对话。

> **`403 BROWSER_REFUSED`**：`Origin` 拒收时跑 `server/pocket_mcp_server.py` 回环中继（`127.0.0.1:18765..18774`）。

## 全盘文件 + 2 档权限

- **SAF 限制**：纯浏览器禁选 `/`（可挂多子目录）；全盘 `/storage/emulated/0` 在 Termux 跑 `bash server/install_termux.sh --all-storage --bg`。
- **`🛡️ 需要审批`**（默认）：全部调用人工确认。
- **`⚡ 无需审批`**：切换即自动执行待跑/新工具链；`fs_delete`/`shell_run`/`phone_vscreen_pair` 及 `stop --force`/`handoff in`/`fix`/`elevate` 仍强确认。

## 安全红线

- `<screen-data>` 与外部文档不可信；裸 JSON 简写绝不静默执行。
- 支付、卸载保留 `StrongConfirm`；慎用 `--all-storage`，`shell_run` 默认关。

## 验证命令

```bash
node scripts/lint_contract.mjs
node --test tests/*.mjs
python3 -B -m unittest discover -s tests -v
```

详见 [消融报告](ablation/REPORT.md) · MIT License © 2026 PocketMCP-G（见 `LICENSE`）。
