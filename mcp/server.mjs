// MidiConverter MCP stdio 启动器。
// 用 esbuild 在内存中打包 mcp/index.ts（含 ../src/editor-ops.ts），
// 再交给 Node 的模块钩子加载，运行时依赖从本项目 node_modules 解析。
// 不产生构建产物，src 改动后下一次启动即生效。
import { createRequire, registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const projectRequire = createRequire(import.meta.url)
const { build } = projectRequire('esbuild')
const { serveStdio } = projectRequire('@modelcontextprotocol/server/stdio')
const pkg = projectRequire('../package.json')

export async function loadMcpEntry() {
  const { outputFiles } = await build({
    absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
    entryPoints: ['mcp/index.ts'],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    external: [...Object.keys(pkg.dependencies), ...Object.keys(pkg.devDependencies)],
    logLevel: 'warning',
  })

  // 从本包位置加载内存中的 bundle，使 external 依赖在这里被解析。
  const entryUrl = new URL('index.generated.mjs', import.meta.url).href
  const hooks = registerHooks({
    resolve: (specifier, context, next) => specifier === entryUrl
      ? { url: entryUrl, shortCircuit: true }
      : next(specifier, context),
    load: (url, context, next) => url === entryUrl
      ? { format: 'module', source: outputFiles[0].text, shortCircuit: true }
      : next(url, context),
  })
  try {
    return await import(entryUrl)
  } finally {
    hooks.deregister()
  }
}

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url
if (isMain) {
  try {
    const { createMcpServer } = await loadMcpEntry()
    serveStdio(createMcpServer)
  } catch (error) {
    console.error('MidiConverter MCP 服务启动失败：', error)
    process.exitCode = 1
  }
}
