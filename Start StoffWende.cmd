@echo off
setlocal
cd /d "%~dp0" || exit /b 1
echo Starting StoffWende. The first build can take several minutes...
docker compose up --build --wait api
if errorlevel 1 (
    echo Startup failed. Check the message above and make sure Docker Desktop is running.
    pause
    exit /b 1
)
start "" "http://localhost:8000/shop/"
