@echo off
title AD-VERSE
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  No se encuentra Node.js. Instalalo desde https://nodejs.org (version LTS) y vuelve a abrir este archivo.
  echo.
  pause
  exit /b
)
echo.
echo  Abre en este ordenador:  http://localhost:3000
echo  Los demas ordenadores deben usar la direccion "En la misma red" que aparece abajo.
echo  NO cierres esta ventana durante la partida.
node server.js
pause
