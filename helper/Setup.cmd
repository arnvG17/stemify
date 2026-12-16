@echo off
title Stemify - Helper Setup
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-windows.ps1"
if errorlevel 1 (echo Setup did not finish. Review the message above.)
pause
