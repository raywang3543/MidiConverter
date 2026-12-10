import { defineConfig } from 'vite'

// 端口固定为 7001（开发）与 7002（预览）。strictPort 让端口被占用时直接报错，
// 而不是顺延到其他端口，保证各项目的入口端口互不冲突。
export default defineConfig({
  server: { host: '127.0.0.1', port: 7001, strictPort: true },
  preview: { host: '127.0.0.1', port: 7002, strictPort: true },
})
