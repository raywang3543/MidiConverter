@echo off
setlocal EnableExtensions DisableDelayedExpansion
if /i "%~1"=="-h" goto usage
if /i "%~1"=="--help" goto usage
goto start

:usage
echo Usage: %~nx0 [Electron options]
exit /b 0

:start
pushd "%~dp0" || exit /b 1
if not exist "node_modules\electron\shared-runtime.cjs" goto install
if not exist "node_modules\.bin\electron.cmd" goto install
if exist "node_modules\.bin\vite.cmd" goto launch
:install
call pnpm install --frozen-lockfile --prod=false
if errorlevel 1 goto failed
:launch
node -e "const fs = require('node:fs'); const out = fs.statSync('dist/index.html', {throwIfNoEntry:false}); const inputs = ['index.html','vite.config.ts','pnpm-lock.yaml','src',...fs.readdirSync('src',{recursive:true}).map(p=>'src/'+p)]; if (!out || inputs.some(p=>fs.statSync(p).mtimeMs>out.mtimeMs)) process.exit(1)"
if errorlevel 1 (
    call pnpm run build
    if errorlevel 1 goto failed
)
node "node_modules\electron\cli.js" . %*
set "rc=%errorlevel%"
popd
exit /b %rc%

:failed
popd
exit /b 1
