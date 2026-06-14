@echo off
title EduTrack v3 — Student Management System
echo.
echo  ================================================
echo    EduTrack v3 — Student Management System
echo  ================================================
echo.

node -v >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js not found. Get it at https://nodejs.org
    pause & exit /b 1
)
echo [OK] Node.js found

set PGPASSWORD=Rudra123
psql -U postgres -h localhost -c "CREATE DATABASE student_management;" 2>nul
echo [OK] Database ready

cd /d "%~dp0backend"
npm install
if %errorlevel% neq 0 ( echo [ERROR] npm install failed & pause & exit /b 1 )
echo [OK] Dependencies installed

echo.
echo  ================================================
echo   URL      : http://localhost:5000
echo   Admin    : admin / admin123
echo   Teacher  : teacher01 / teacher123
echo  ================================================
echo.
node server.js
pause
