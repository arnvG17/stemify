@echo off
title Stemify - Local Helper
if exist "%~dp0.tools\node\node.exe" ("%~dp0.tools\node\node.exe" "%~dp0server.mjs" %*) else (node.exe "%~dp0server.mjs" %*)
if errorlevel 1 (echo Run Setup.cmd first. The helper needs Node.js 22 or newer.)
pause
