# MidiConverter

[简体中文](README.zh-CN.md)

A score converter with web, Electron desktop and MCP interfaces. A standalone clone is sufficient.

Use Node.js 24 and pnpm 10.30.1 where possible. Run `pnpm install --frozen-lockfile` in the repository root. If you previously used npm, move the old `node_modules` aside first.

| Entry point | macOS / Linux | Windows |
| --- | --- | --- |
| Web preview | `./start-service.sh` | `start-service.bat` |
| Desktop client | `./start-client.sh` | `start-client.bat` |

You can also launch desktop with `pnpm run client`. In a standalone clone, first launch installs Electron under `.electron/<version>/<platform>-<arch>/`. As SakuraGame submodules, the six tools share `ThirdParty/.electron/`. After updates run `pnpm install --frozen-lockfile` to apply the Electron patch pinned by the lockfile.

Launchers install dependencies and build the web app as needed. Preview defaults to [127.0.0.1:7002](http://127.0.0.1:7002/). The desktop client loads local build output directly.

- For development run `pnpm run dev` and open [127.0.0.1:7001](http://127.0.0.1:7001/).
- Run `pnpm run build` to check types and generate `dist/`.
- Run `pnpm run mcp:test` to verify MCP. Configure your client to run `node` with the absolute path to `mcp/server.mjs` over stdio.
