@echo off
REM ============================================================================
REM  Bahnkorridor WebGIS - one-click launcher (portable)
REM  Double-click. Self-elevates, ensures GeoServer is up, serves this folder
REM  on :8000, opens the frontend in the default browser.
REM
REM  PORTABLE: uses "conda run -n pointcloud" to execute Python, rather than
REM  a hardcoded path like C:\Users\<name>\...\anaconda3\python.exe. This
REM  works on any machine/user where conda is on PATH and the "pointcloud"
REM  env exists -- no editing required, regardless of username, install
REM  drive, or Anaconda vs Miniconda vs Miniforge.
REM
REM  Requirement: `conda init cmd.exe` must have been run once on this
REM  machine (so `conda` is recognised in a new cmd.exe window). This is
REM  done automatically by the Anaconda/Miniconda installer in most cases;
REM  if not, run it once manually: <conda_install_dir>\condabin\conda.bat init cmd.exe
REM ============================================================================

REM ---- self-elevate to Administrator ----------------------------------------
net session >nul 2>&1
if %errorlevel% neq 0 (
    powershell -Command "Start-Process -Verb RunAs -FilePath '%~f0'"
    exit /b
)

title Bahnkorridor WebGIS launcher
cd /d "%~dp0"

set "FRONTEND=index.html"
set "PORT=8000"
set "CONDA_ENV=pointcloud"
set "GS_BIN=C:\Program Files\GeoServer\bin"
set "APP_URL=http://localhost:%PORT%/%FRONTEND%"

echo ============================================================
echo  Bahnkorridor WebGIS launcher   (%CD%)
echo ============================================================
echo.

if not exist "%FRONTEND%" (
    echo [ERROR] "%FRONTEND%" not found here. Put this .bat in the frontend folder.
    echo.
    pause
    exit /b 1
)

REM ---- 0) Confirm conda is available and the env exists -----------------------
echo [0/3] Checking conda + "%CONDA_ENV%" environment ...
where conda >nul 2>&1
if errorlevel 1 (
    echo [ERROR] "conda" is not recognised in this terminal.
    echo         Run this once, then try again:
    echo           ^<your_conda_install_dir^>\condabin\conda.bat init cmd.exe
    echo         Then close and reopen this .bat / your terminal.
    echo.
    pause
    exit /b 1
)

call conda run -n %CONDA_ENV% python --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Conda env "%CONDA_ENV%" not found or has no python.
    echo         Create it first:  conda env create -f environment.yml
    echo         ^(run from the project root, one level above frontend^)
    echo.
    pause
    exit /b 1
)
echo       OK — conda env "%CONDA_ENV%" found.
echo.

REM ---- 1) GeoServer: start only if not already on :8080 ----------------------
echo [1/3] GeoServer check ...
powershell -NoProfile -Command "try{(New-Object Net.Sockets.TcpClient).Connect('localhost',8080);exit 0}catch{exit 1}" >nul 2>&1
if %errorlevel% equ 0 (
    echo       Already running.
) else (
    if exist "%GS_BIN%\startup.bat" (
        echo       Starting GeoServer ^(this takes a minute^) -- minimized window ...
        start "GeoServer" /MIN /D "%GS_BIN%" cmd /c startup.bat
    ) else (
        echo       [WARN] startup.bat not in "%GS_BIN%" - start GeoServer manually if needed.
        echo       ^(Edit GS_BIN near the top of this .bat if GeoServer is installed elsewhere.^)
    )
)
echo.

REM ---- 2) Web server on :8000 (range-capable, CORS proxy to GeoServer) -------
echo [2/3] Starting web server on :%PORT% -- minimized window ...
REM Use the range-capable server (range_server.py) - NOT python -m http.server.
REM Potree loads octree.bin via HTTP Range requests; http.server ignores them
REM and returns the whole file, which makes the 3D panel render black.
start "WebGIS server" /MIN /D "%CD%" conda run -n %CONDA_ENV% python "%CD%\range_server.py" %PORT%

REM wait for :8000 (range server) to be ready
set /a t=0
:wait8000
timeout /t 1 /nobreak >nul
powershell -NoProfile -Command "try{(New-Object Net.Sockets.TcpClient).Connect('localhost',%PORT%);exit 0}catch{exit 1}" >nul 2>&1
if %errorlevel% equ 0 goto gs_check
set /a t+=1
if %t% lss 15 goto wait8000
echo       [WARN] Range server not answering yet.
:gs_check

REM wait for GeoServer :8080 — startup.bat can take 30-60 s
echo       Waiting for GeoServer on :8080 (up to 90 s) ...
set /a g=0
:wait8080
timeout /t 2 /nobreak >nul
powershell -NoProfile -Command "try{(New-Object Net.Sockets.TcpClient).Connect('localhost',8080);exit 0}catch{exit 1}" >nul 2>&1
if %errorlevel% equ 0 goto warmup
set /a g+=1
if %g% lss 45 goto wait8080
echo       [WARN] GeoServer not answering after 90 s - opening browser anyway.
echo       If the map shows no data, wait a minute and refresh.
goto ready

REM ---- WFS warm-up ------------------------------------------------------------
REM Port 8080 accepting a TCP connection only means Jetty's listener is up —
REM GeoServer's catalog/WFS servlet can take several more seconds to actually
REM be ready to serve GetFeature requests. Opening the browser right after the
REM TCP check (old behaviour) meant the frontend's first fetch often hit
REM GeoServer mid-warmup and timed out, requiring a manual refresh.
REM
REM Fix: poll the REAL WFS endpoint for the layer the frontend needs, not just
REM the TCP port, until it returns actual data (or we give up after ~60s).
REM
REM The query string is built inside PowerShell using [char]38 for '&' rather
REM than a literal ampersand, so cmd.exe never has to parse a raw '&' inside
REM the -Command string (cmd's escaping rules for '&' inside quotes are
REM inconsistent across versions — this sidesteps the problem entirely).
:warmup
echo       GeoServer port open — warming up WFS (up to 60 s) ...
set /a w=0
:wait_wfs
powershell -NoProfile -Command "$a=[char]38; $u='http://localhost:8080/geoserver/bahnkorridor/wfs?service=WFS'+$a+'version=2.0.0'+$a+'request=GetFeature'+$a+'typeNames=bahnkorridor:rail_tree_risk'+$a+'outputFormat=application/json'+$a+'count=1'; try{$r=Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 5; if($r.StatusCode -eq 200 -and $r.Content.Length -gt 10){exit 0}else{exit 1}}catch{exit 1}" >nul 2>&1
if %errorlevel% equ 0 goto ready
set /a w+=1
if %w% lss 20 (
    timeout /t 3 /nobreak >nul
    goto wait_wfs
)
echo       [WARN] WFS still not responding after warm-up window - opening browser anyway.
echo       If the map shows no data, wait a moment and refresh.
:ready
echo       GeoServer ready.
echo.

REM ---- 3) Open default browser ----------------------------------------------
echo [3/3] Opening %APP_URL%
start "" "%APP_URL%"
echo.
echo GeoServer and WebGIS server are running MINIMIZED in the taskbar.
echo Restore them from the taskbar if you need to see their logs.
echo Close them (or Ctrl+C inside) to stop. This launcher window can be closed.
timeout /t 6 /nobreak >nul
exit /b 0
