// 桌面客户端：Electron 外壳 + 自定义协议加载构建产物。
// - 默认：注册 midi-converter:// 协议，直接读取 dist/，不占用端口，也不依赖 Web 服务。
// - 开发：设置 ELECTRON_DEV_URL 后改为加载 Vite 开发服务器（热更新）。
const { app, BrowserWindow, Menu, net, protocol, session, shell } = require("electron");
const { stat } = require("node:fs/promises");
const { extname, resolve, sep } = require("node:path");
const { pathToFileURL } = require("node:url");

const SCHEME = "midi-converter";
const HOST = "app";
const APP_URL = `${SCHEME}://${HOST}/`;
const WEB_ROOT = resolve(__dirname, "..", "dist");
const DEV_URL = (process.env.ELECTRON_DEV_URL || "").trim().replace(/\/+$/, "");

const CSP = [
  "default-src 'self'",
  // Tone.js 会从 blob: 创建 Worker 与 AudioWorklet 模块，必须放行 blob:
  "script-src 'self' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

// 必须在 app.whenReady() 之前注册，协议才会被当作标准、安全的来源。
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

function isAppUrl(url) {
  return url.protocol === `${SCHEME}:` && url.host === HOST && !url.username && !url.password;
}

function isExternal(url) {
  return url.protocol === "http:" || url.protocol === "https:";
}

function openExternal(url) {
  if (isExternal(url)) void shell.openExternal(url.href).catch(console.error);
}

async function serveApp(request) {
  const url = new URL(request.url);
  if (!isAppUrl(url)) return new Response(null, { status: 404 });
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  try {
    const pathname = decodeURIComponent(url.pathname);
    if (pathname.includes("\0") || !pathname.startsWith("/")) return new Response(null, { status: 400 });
    const relative = "." + (pathname.endsWith("/") ? pathname + "index.html" : pathname);
    const filePath = resolve(WEB_ROOT, relative);
    // 只允许读取 dist/ 内的文件
    if (!filePath.startsWith(WEB_ROOT + sep) || !(await stat(filePath)).isFile()) {
      return new Response(null, { status: 404 });
    }
    const file = await net.fetch(pathToFileURL(filePath).href, { method: request.method });
    const headers = new Headers(file.headers);
    headers.set("Content-Security-Policy", CSP);
    headers.set("X-Content-Type-Options", "nosniff");
    const type = MIME_TYPES[extname(filePath).toLowerCase()];
    if (type) headers.set("Content-Type", type);
    return new Response(file.body, { status: file.status, headers });
  } catch (error) {
    if (error instanceof URIError) return new Response(null, { status: 400 });
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return new Response(null, { status: 404 });
    console.error("加载本地页面失败", error);
    return new Response(null, { status: 500 });
  }
}

let window;

function showWindow(sharedUrl) {
  if (!window) {
    window = new BrowserWindow({
      width: 1180,
      height: 880,
      minWidth: 760,
      minHeight: 600,
      title: "",
      backgroundColor: "#0e1117",
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    window.setTitle("");
    window.on("page-title-updated", (event) => event.preventDefault());
    window.on("closed", () => {
      window = undefined;
    });
    window.webContents.on("will-navigate", (event, target) => {
      const url = new URL(target);
      if (isAppUrl(url) || (DEV_URL && target.startsWith(DEV_URL))) return;
      event.preventDefault();
      openExternal(url);
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
      openExternal(new URL(url));
      return { action: "deny" };
    });
  }

  // 分享链接（#score=...）来自 MCP 的 create_editor_link，优先于默认首页
  const target = sharedUrl || (DEV_URL ? `${DEV_URL}/` : APP_URL);
  if (window.webContents.getURL() !== target) {
    void window.loadURL(target).catch((error) => {
      if (error.code !== "ERR_ABORTED") console.error("打开转换工具失败", error);
    });
  }
  if (window.isMinimized()) window.restore();
  window.focus();
}

app.setName("MidiConverter");
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const shared = argv.find((arg) => arg.startsWith(`${SCHEME}://${HOST}/#score=`));
    showWindow(shared);
  });
  app.on("activate", () => showWindow());
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app
    .whenReady()
    .then(() => {
      protocol.handle(SCHEME, serveApp);
      // 页面不需要任何系统权限
      session.defaultSession.setPermissionCheckHandler(() => false);
      session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: "应用",
            submenu: [
              { role: "about", label: "关于" },
              { type: "separator" },
              { role: "quit", label: "退出" },
            ],
          },
          {
            label: "编辑",
            submenu: [
              { role: "undo", label: "撤销" },
              { role: "redo", label: "重做" },
              { type: "separator" },
              { role: "cut", label: "剪切" },
              { role: "copy", label: "复制" },
              { role: "paste", label: "粘贴" },
              { role: "selectAll", label: "全选" },
            ],
          },
          {
            label: "显示",
            submenu: [
              { role: "reload", label: "重新载入" },
              { role: "resetZoom", label: "实际大小" },
              { role: "zoomIn", label: "放大" },
              { role: "zoomOut", label: "缩小" },
              { type: "separator" },
              { role: "togglefullscreen", label: "切换全屏" },
              { role: "toggleDevTools", label: "开发者工具" },
            ],
          },
          {
            label: "窗口",
            submenu: [
              { role: "minimize", label: "最小化" },
              { role: "close", label: "关闭窗口" },
            ],
          },
        ]),
      );
      showWindow();
    })
    .catch((error) => {
      console.error(error);
      app.exit(1);
    });
}
