@echo off
title Living Survivors AI - Bridge Server (IA + Voz)
echo =========================================================
echo   LIVING SURVIVORS AI - SERVIDOR DE IA E VOZ (BUILD 42)
echo =========================================================
echo.
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERRO] Node.js nao encontrado!
    echo Baixe e instale gratuitamente em: https://nodejs.org/
    pause
    exit /b 1
)
echo [*] Abrindo painel de configuracao em http://localhost:3000 ...
start "" "http://localhost:3000"
echo [*] Iniciando servidor... Mantenha esta janela aberta enquanto joga!
echo [*] Modo hot-reload ativado (node --watch): alteracoes em sources/ reiniciam o servidor automaticamente!
echo.
node --watch sources/server.js
pause
