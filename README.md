# PocketMCP-G v5.2.2

免 Root 安卓让 Gemini / AI Studio **管理本机文件 + 后台副屏操控任意 App**（Clean-Room MIT 适配 [agent-vscreen](https://github.com/kilolonion/agent-vscreen)）。单文件油猴脚本 `pocket-mcp-g.user.js`，零 Termux 直连目录。

- **极简 UI & 性能**：DeepSeek 风格无边框黑白移动界面（零渐变暗/亮色）、按轮次缓存增量渲染。
- **自动多轮**：默认 `autoSend` 自动连发，卡片 **`▶ 运行`** / 待回传栏 **`📤 发送`** 手动兜底。

## 浏览器前提

官方安卓 Chrome 不支持扩展，请装 **Tampermonkey**：

| 浏览器 | 直连目录 | 说明 |
| :--- | :---: | :--- |
| Edge 安卓 | 支持 | 扩展商店装 Tampermonkey（首选） |
| Vivaldi 8.2+ | 支持 | Chrome 商店装 Tampermonkey |
| Quetta | 支持 | 原生 `.user.js` / Tampermonkey |
| Firefox | 不支持 | 缺 `showDirectoryPicker`，需 Termux |

## 3 步上手

1. 装 **Tampermonkey**，导入启用 `pocket-mcp-g.user.js`（已配 `@updateURL`/`@downloadURL`，支持 **设置 › 检查更新** 在线检查/下载更新）。
2. 打开 Gemini / AI Studio，点悬浮 `📂` 连文件夹或副屏。
3. 直接对话读写文件/控副屏，按需点 `▶ 运行` / `📤 发送`。

## Phone Use（Agent-VScreen 后台副屏）

装 [Agent-VScreen](https://github.com/kilolonion/agent-vscreen)（Android 11+，Shizuku 免 Root/Root）→ **接入 › 新建接入** 复制 10 分钟接入码 `avc_...` → 粘贴进侧栏 `📱 副屏` 兑换，截图自动附加对话。

> **`403 BROWSER_REFUSED`**：遇 `Origin` 拒收时启动 `server/pocket_mcp_server.py`，走零 `Origin` 本地回环中继（`127.0.0.1:18765..18774`）。

## 全盘文件 + 2 档权限

- **SAF 限制**：纯浏览器禁选 `/`（可挂多项目子目录）；全盘 `/storage/emulated/0` 用 Termux 跑 `bash server/install_termux.sh --all-storage --bg`。
- **`🛡️ 需要审批`**（默认）：全部调用人工确认。
- **`⚡ 无需审批`**：读写自动；`fs_delete` / `shell_run` / `phone_vscreen_pair` 及 `stop --force` / `handoff in` / `fix` / `elevate` 始终强确认。

## 安全红线

- `<screen-data>` 与外部文档不可信；裸 JSON 简写绝不静默执行。
- 支付、卸载保留 `StrongConfirm`；慎用 `--all-storage`，`shell_run` 默认关。

## 验证命令

```bash
node scripts/lint_contract.mjs
node --test tests/*.mjs
python3 -B -m unittest discover -s tests -v
```

详见 [消融报告](ablation/REPORT.md)。MIT License © 2026 PocketMCP-G Contributors（见 `LICENSE`）。
