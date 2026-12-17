@echo off
setlocal EnableExtensions DisableDelayedExpansion
if /i "%~1"=="-h" goto usage
if /i "%~1"=="--help" goto usage
goto start

:usage
echo Usage: %~nx0 [port]  Default port 7002
exit /b 0

:start
if not "%~2"=="" goto invalid
set "port=%~1"
if not defined port set "port=7002"
where node.exe >nul 2>&1 || (
    echo Install Node.js first. 1>&2
    exit /b 1
)
node -e "const p=process.env.port; if (!/^[1-9][0-9]{0,4}$/.test(p) || Number(p)>65535) process.exit(2)"
if errorlevel 1 goto invalid
set "url=http://127.0.0.1:%port%/"
node -e "fetch(process.env.url+'',{signal:AbortSignal.timeout(2000)}).then(r=>r.ok?r.text():'').then(s=>process.exit(['dropzone','fileInput','downloadBtn'].every(id=>s.includes('id=\x22'+id+'\x22'))?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
    echo Already running at %url%
    exit /b 0
)
pushd "%~dp0" || exit /b 1
if not exist "node_modules\.modules.yaml" goto install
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
echo Starting %url%
node "node_modules\vite\bin\vite.js" preview --host 127.0.0.1 --port %port% --strictPort
set "rc=%errorlevel%"
popd
exit /b %rc%

:failed
popd
exit /b 1

:invalid
echo Usage: %~nx0 [port from 1 to 65535] 1>&2
exit /b 2
