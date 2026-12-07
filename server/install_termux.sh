#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
set -euo pipefail
SD="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$HOME/.local/share/pocket-mcp-g"; CFG="$HOME/.config/pocket-mcp-g"
TOK="$CFG/token"; LOG="$CFG/server.log"; DST="$APP/pocket_mcp_server.py"
ROOT=""; ROOT_EXPLICIT=0; ALL_STORAGE=0; PORT=3847; MODE=none; EXTRA=()
die(){ echo "Error: $1" >&2; exit "${2:-2}"; }
has(){ command -v "$1" >/dev/null 2>&1; }
while (($#)); do
  case "$1" in
    --no-start) MODE=none; shift;;
    --start) MODE=fg; shift;;
    --bg) MODE=bg; shift;;
    --root) [[ $# -ge 2 && -n "$2" ]] || die "--root requires a dir"; ROOT="$2"; ROOT_EXPLICIT=1; shift 2;;
    --all-storage) ALL_STORAGE=1; shift;;
    --port) [[ $# -ge 2 && "$2" =~ ^[0-9]+$ ]] && ((10#$2>=1&&10#$2<=65535)) || die "--port requires 1..65535"; PORT=$((10#$2)); shift 2;;
    --enable-shell|--backup) EXTRA+=("$1"); shift;;
    *) die "Unknown option: $1";;
  esac
done
((ALL_STORAGE && ROOT_EXPLICIT)) && die "--all-storage cannot be combined with --root"
has python3 || { has pkg && pkg update -y && pkg install -y python || die "python3 required" 1; }
if ((ROOT_EXPLICIT)); then
  [[ -d "$ROOT" ]] || die "--root does not exist: $ROOT"
elif ((ALL_STORAGE)); then
  [[ -d "$HOME/storage/shared" ]] || die "--all-storage requires shared storage. Run 'termux-setup-storage' first."
  ROOT="$HOME/storage/shared"
  echo "[!] --all-storage exposes shared storage (/storage/emulated/0). Android/data remains isolated by OS."
elif [[ -d "$HOME/storage/shared" ]]; then
  ROOT="$HOME/storage/shared/Documents/pocket-mcp"; mkdir -p "$ROOT"
else
  [[ "${PREFIX:-}" == *com.termux* ]] && echo "[!] Run 'termux-setup-storage' first."
  ROOT="$HOME/pocket-mcp-workspace"; mkdir -p "$ROOT"
fi
mkdir -p "$APP" "$CFG"; chmod 700 "$CFG"
cp "$SD/pocket_mcp_server.py" "$DST"; chmod 700 "$DST"
[[ -L "$TOK" ]] && die "Refusing symlink token: $TOK" 1
if [[ ! -s "$TOK" ]]; then
  (umask 077; python3 -c "import secrets;print(secrets.token_urlsafe(32))" > "$TOK")
  chmod 600 "$TOK"; echo "Token (0600): $(<"$TOK")"
else
  chmod 600 "$TOK"; echo "Using token: $TOK"
fi
EX="${EXTRA[*]:+ ${EXTRA[*]}}"
CMD=(python3 "$DST" --root "$ROOT" --port "$PORT" --token-file "$TOK" ${EXTRA[@]+"${EXTRA[@]}"})
echo "URL:  http://127.0.0.1:${PORT} (Root: ${ROOT})"
echo "VScreen: zero-Origin relay auto-scans 127.0.0.1:18765..18774 (--vscreen-url to pin)"
echo "FG:   python3 \"${DST}\" --root \"${ROOT}\" --port ${PORT}${EX}"
echo "BG:   termux-wake-lock && nohup python3 \"${DST}\" --root \"${ROOT}\" --port ${PORT}${EX} >\"${LOG}\" 2>&1 &"
echo "Stop: pkill -f pocket_mcp_server.py"
if [[ "$MODE" == fg ]]; then exec "${CMD[@]}"
elif [[ "$MODE" == bg ]]; then has termux-wake-lock && termux-wake-lock || true; nohup "${CMD[@]}" >"$LOG" 2>&1 & echo "PID $! -> $LOG"
fi
