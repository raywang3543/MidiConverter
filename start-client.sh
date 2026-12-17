#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  printf '用法：%s [Electron 参数]\n启动乐谱转换工具的桌面客户端。页面来自 dist/，源码比 dist/ 新时会先重新构建。\n' "$0"
  exit 0
fi

CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if ! command -v node >/dev/null || ! command -v pnpm >/dev/null; then
  printf '启动客户端需要 Node.js 20.19+ 或 22.12+ 和 pnpm。\n' >&2
  exit 1
fi

if [[ ! -f node_modules/electron/shared-runtime.cjs || ! -x node_modules/.bin/electron || ! -x node_modules/.bin/vite ]]; then
  pnpm install --frozen-lockfile --prod=false
fi

if [[ ! -f dist/index.html ]]; then
  printf '未找到 dist/，正在构建…\n'
  pnpm run build
elif [[ -n "$(find src index.html vite.config.ts pnpm-lock.yaml -newer dist/index.html -print -quit 2>/dev/null)" ]]; then
  printf '源码比 dist/ 新，正在重新构建…\n'
  pnpm run build
fi

exec ./node_modules/.bin/electron . "$@"
