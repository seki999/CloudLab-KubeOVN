@echo off
rem Starts CloudLab-KubeOVN (VM + console tunnel) and opens the browser.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-CloudLab.ps1" %*
if errorlevel 1 pause
