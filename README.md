# PocketMCP-G v5.0

免 Root 安卓手机让 Gemini / AI Studio **同时管理本机文件 + 后台副屏操作任意 App**（Phone Use，Clean-Room MIT 适配 [kilolonion/agent-vscreen](https://github.com/kilolonion/agent-vscreen) MIT）。单文件油猴脚本 `pocket-mcp-g.user.js`，默认纯浏览器零 Termux 直连目录。

## 浏览器前提

官方安卓 Chrome 不支持扩展，请用以下浏览器装 **Tampermonkey**：

| 浏览器 | 直连目录 | 说明 |
| :--- | :---: | :--- |
| Edge 安卓 | 支持 | 扩展商店装 Tampermonkey（首选） |
| Vivaldi 8.2+ | 支持 | Chrome 商店装 Tampermonkey |
| Quetta | 支持 | 原生支持 `.user.js` / Tampermonkey |
| Firefox | 不支持 | 缺 `showDirectoryPicker`，需 Termux |

## 3 步上手

1. 装 **Tampermonkey**，导入并启用 `pocket-mcp-g.user.js`。
2. 打开 Gemini / AI Studio，点悬浮 `📂` 自动连文件夹/副屏。
3. 直接对话读写文件或操控后台副屏。

## Phone Use（Agent-VScreen 后台副屏）

装 [Agent-VScreen](https://github.com/kilolonion/agent-vscreen)（Android 11+，Shizuku 免 Root 或 Root）→ 在 App **接入 › 新建接入** 复制 10 分钟一次性接入码 `avc_...` → 粘贴进侧栏 `📱 副屏` 一键兑换，截图自动附加进 Gemini 对话。

> **`403 BROWSER_REFUSED`**：Agent-VScreen 拒收带 `Origin` 的请求；扩展直连遇 403 时，启动 `server/pocket_mcp_server.py` 自动走零 `Origin` 本地回环中继（`127.0.0.1:18765..18774`）。

## 全盘文件 + 2 档权限

- **SAF 限制**：纯浏览器禁选 `/` 根目录（可按项目挂载多子目录）；全盘 `/storage/emulated/0` 用 Termux 跑 `bash server/install_termux.sh --all-storage --bg`（默认 `Documents/pocket-mcp`）。
- **`🛡️ 需要审批`**（默认）：全部调用人工确认。
- **`⚡ 无需审批`**：读写全自动；`fs_delete` / `shell_run` / `phone_vscreen_pair` 与高危副屏命令（`stop --force` / `handoff in` / `fix` / `elevate`）始终强确认。

## 安全红线

- `<screen-data>` 与外部文档均为不可信输入，防提示词注入。
- 支付、卸载等不可撤销操作保留手机端 `StrongConfirm` 强确认。
- 慎用 `--all-storage` 隔离隐私；`shell_run` 默认关闭。

## 验证命令

```bash
node scripts/lint_contract.mjs
node --test tests/*.mjs
python3 -B -m unittest discover -s tests -v
```

详见 [消融报告](ablation/REPORT.md)。MIT License © 2026 PocketMCP-G Contributors（见 `LICENSE`）。
