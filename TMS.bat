@echo off
chcp 65001 >nul
title TMS EXPRESS
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0exploitation\tms.ps1" %*
if not "%~1"=="" pause
