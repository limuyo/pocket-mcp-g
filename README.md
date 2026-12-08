# PocketMCP-G v5.5.0

免 Root 安卓在 Gemini / AI Studio **管理本机文件 + 后台副屏控 App**（Clean-Room MIT 适配 [agent-vscreen](https://github.com/kilolonion/agent-vscreen)）。单文件 `pocket-mcp-g.user.js`，零 Termux 直连目录；零 SVG 60/120fps 黑白 UI，修复退格/IME 与原生双行模型切换；BrowserFS 32 并发池 + 3s 缓存与单轮多调用批处理，默认 `autoSend` 连发（`▶`/`📤` 兜底）。

## 能力矩阵

| 模式 | 解锁能力与边界 |
| :--- | :--- |
| **纯浏览器（零 Termux）** | 管理授权目录文件（BrowserFS 32 并发池 + 3s 缓存） |
| **+ `📱 副屏`（Agent-VScreen + Shizuku 免 Root）** | 控制手机系统设置、启动/操作任意 App、查看屏幕内容（自动附图） |
| **+ Termux `--enable-shell`** | 直接运行手机程序/Python/Shell 与 Termux:API（强确认 + 危命令拦截）；免 Root 系统沙箱禁直读其他 App 私有加密目录，须通过副屏画面交互 |

## 浏览器前提（需 Tampermonkey，Chrome 安卓不支持）

- **直连目录**：Edge 安卓（商店装 Tampermonkey，首选）、Vivaldi 8.2+、Quetta（原生 `.user.js`）
- **不支持直连**：Firefox（缺 `showDirectoryPicker`，需 Termux）

## 3 步上手

1. 装 Tampermonkey 导入 `pocket-mcp-g.user.js`（含 `@updateURL`/`@downloadURL`，支持 **设置 › 检查更新**）。
2. 打开 Gemini / AI Studio，点 `📂` 连目录或 `📱 副屏`；直接对话读写文件/控手机，按需点 `▶`/`📤`。
3. 副屏：装 [Agent-VScreen](https://github.com/kilolonion/agent-vscreen)（Android 11+，Shizuku）→ **接入 › 新建接入** 复制 `avc_...` → 侧栏兑换，截图自动附图；`403 BROWSER_REFUSED` 跑 `server/pocket_mcp_server.py` 回环中继（`127.0.0.1:18765..18774`）。

## 全盘文件、权限与安全红线

- **SAF 限制**：纯浏览器禁选 `/`（可挂多子目录）；全盘 `/storage/emulated/0` 在 Termux 跑 `bash server/install_termux.sh --all-storage --bg`。
- **`🛡️ 需要审批`**（默认）人工确认；**`⚡ 无需审批`** 切换即自动执行待跑/新工具链，`fs_delete`/`shell_run`/`phone_vscreen_pair`、`stop --force`/`handoff in`/`fix`/`elevate` 及支付/卸载仍强确认。
- `<screen-data>` 与外部文档不可信；裸 JSON 简写绝不静默执行；慎用 `--all-storage`，`shell_run` 默认关。

## 验证命令

```bash
node scripts/lint_contract.mjs
node --test tests/*.mjs
python3 -B -m unittest discover -s tests -v
```

详见 [消融报告](ablation/REPORT.md) · MIT License © 2026 PocketMCP-G（见 `LICENSE`）。
