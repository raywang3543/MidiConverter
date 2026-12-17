#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  printf '用法：%s [端口]\n启动本地乐谱转换服务，默认端口为 7002。\n' "$0"
  exit 0
fi

port="${1:-7002}"
if (( $# > 1 )) || [[ ! "$port" =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
  printf '请提供 1 到 65535 之间的端口号。\n' >&2
  exit 2
fi

CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
url="http://127.0.0.1:$port/"

if command -v curl >/dev/null &&
   page="$(curl --noproxy '*' --fail --silent --max-time 2 "$url")" &&
   [[ "$page" == *'id="dropzone"'* && "$page" == *'id="fileInput"'* && "$page" == *'id="downloadBtn"'* ]]; then
  printf '乐谱转换服务已运行：%s\n' "$url"
  exit 0
fi

if ! command -v node >/dev/null || ! command -v pnpm >/dev/null; then
  printf '启动网页服务需要 Node.js 20.19+ 或 22.12+ 和 pnpm。\n' >&2
  exit 1
fi

if [[ ! -f node_modules/.modules.yaml || ! -x node_modules/.bin/vite ]]; then
  pnpm install --frozen-lockfile --prod=false
fi

if [[ ! -f dist/index.html ]]; then
  printf '未找到 dist/，正在构建…\n'
  pnpm run build
elif [[ -n "$(find src index.html vite.config.ts pnpm-lock.yaml -newer dist/index.html -print -quit 2>/dev/null)" ]]; then
  printf '源码比 dist/ 新，正在重新构建…\n'
  pnpm run build
fi

printf '正在启动乐谱转换服务：%s\n' "$url"
exec ./node_modules/.bin/vite preview --host 127.0.0.1 --port "$port" --strictPort
