# MidiConverter

乐谱转换工具，提供网页、Electron 桌面客户端和 MCP 服务。单独克隆本仓库即可运行。

建议使用 Node.js 24 和 pnpm 10.30.1。在仓库根目录执行 `pnpm install --frozen-lockfile`。如果先前用 npm 安装过依赖，建议先移走旧的 `node_modules`。

| 入口 | macOS / Linux | Windows |
| --- | --- | --- |
| 网页预览 | `./start-service.sh` | `start-service.bat` |
| 桌面客户端 | `./start-client.sh` | `start-client.bat` |

启动脚本会按需安装依赖和构建网页。预览默认使用 [127.0.0.1:7002](http://127.0.0.1:7002/)。桌面客户端直接加载本地构建产物。

- 开发时运行 `pnpm run dev`，打开 [127.0.0.1:7001](http://127.0.0.1:7001/)。
- 运行 `pnpm run build` 检查类型并生成 `dist/`。
- 运行 `pnpm run mcp:test` 验证 MCP。配置 MCP 客户端时用 `node` 启动 `mcp/server.mjs` 的绝对路径，使用标准输入输出通信。
