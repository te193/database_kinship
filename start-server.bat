@echo off
chcp 65001 > nul

:: 获取本机局域网IP
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /i "IPv4" ^| findstr /v /i "127.0.0.1"') do (
    set "ip=%%a"
    set "ip=!ip:~1!"
    goto :found
)

:found
if not defined ip set "ip=localhost"

echo ==========================================
echo   数据血缘关系图 - 本地服务
echo ==========================================
echo.
echo 正在启动服务，端口 8080...
echo.
echo 本机访问:   http://localhost:8080
echo 局域网访问: http://%ip%:8080
echo.
echo 按 Ctrl+C 停止服务
echo ==========================================
cd /d "%~dp0"
python -m http.server 8080 --bind 0.0.0.0
