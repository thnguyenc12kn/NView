@echo off
chcp 65001 >nul
title NView
if not exist "%~dp0app\package.json" (
  echo Hay giai nen file zip truoc: chuot phai vao file zip, chon Extract All, roi chay lai CAI-DAT.bat
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0cai-dat.ps1"
echo.
pause
