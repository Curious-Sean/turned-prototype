@echo off
REM Starts Turned in Docker on Windows. Double-click this file.
REM The first run sets Turned up, every later run shows a menu.
REM The script needs no administrator rights and downloads no other scripts. Docker downloads the images that
REM compose.yaml and the Dockerfile name. docs/docker.md lists the same commands for doing it by hand.
setlocal
title Turned

REM Work in the folder of this script, where compose.yaml is.
cd /d "%~dp0"
REM Opened inside the ZIP, Windows unpacks only this one file.
if not exist "compose.yaml" goto not_unpacked

REM Is Docker installed and running?
where docker >nul 2>&1
if errorlevel 1 goto no_docker
docker info >nul 2>&1
if errorlevel 1 goto docker_stopped

REM Did Turned already store data in Docker? Docker Compose names the volume after this folder.
REM The placeholder password only lets "config" run, it is not stored.
REM No "$" at the end of the pattern: findstr finds it only in files with Windows line breaks, Docker prints others.
set "VOLUME="
set "POSTGRES_PASSWORD=placeholder"
for /f "tokens=2" %%v in ('docker compose config ^| findstr /r /c:"name: .*_turned-datenbank"') do set "VOLUME=%%v"
REM From here on, only the password in .env counts.
set "POSTGRES_PASSWORD="
if not defined VOLUME goto no_compose
docker volume inspect "%VOLUME%" >nul 2>&1
if not errorlevel 1 goto has_database

REM First run: there is no database yet.
call :has_password
if errorlevel 1 call :create_password
if errorlevel 1 goto failed
call :start
if errorlevel 1 goto failed
call :first_account
if errorlevel 1 goto failed
call :open_browser
goto end

:has_database
REM There is a database, but its password is not in .env. A new password would lock Turned out of its data.
call :has_password
if errorlevel 1 goto password_missing

echo.
echo   Turned
echo   1  Start
echo   2  Stop
echo   3  Update
echo   4  Create an account
echo   5  Forgotten password
echo   6  Quit
choice /c 123456 /n /m "Press a number: "
if errorlevel 6 exit /b 0
if errorlevel 5 goto reset_password
if errorlevel 4 goto create_account
if errorlevel 3 goto update
if errorlevel 2 goto stop

call :start
if errorlevel 1 goto failed
call :first_account
if errorlevel 1 goto failed
call :open_browser
goto end

:stop
REM Stops and removes the containers. The data stays in the volumes.
docker compose down --remove-orphans
if errorlevel 1 goto failed
goto end

:update
REM The script does not fetch new code itself, it builds the code in this folder.
echo First get the new code: with "git pull" or as a new ZIP, see "Updating" in docs/docker.md.
choice /c YN /m "Is the new code in this folder"
if errorlevel 2 goto end
docker compose build --pull
if errorlevel 1 goto failed
call :start
if errorlevel 1 goto failed
call :open_browser
goto end

:create_account
call :start
if errorlevel 1 goto failed
call :ask_name
docker compose exec turned npm run konto:anlegen -- "%ACCOUNT%"
if errorlevel 1 goto failed
echo "Startpasswort" is the start password. It appears only once.
goto end

:reset_password
call :start
if errorlevel 1 goto failed
call :ask_name
docker compose exec turned npm run passwort:zuruecksetzen -- "%ACCOUNT%"
if errorlevel 1 goto failed
echo "Startpasswort" is the new start password. It appears only once.
goto end

REM ---------- Building blocks ----------

:has_password
REM Is there a database password in .env?
if not exist ".env" exit /b 1
findstr /r /c:"^ *POSTGRES_PASSWORD *=.*[0-9A-Za-z]" ".env" >nul
exit /b %errorlevel%

:create_password
REM Add a random database password to .env. Everything already in the file stays.
REM PowerShell only runs this one line, because the batch language has no safe random numbers.
set "PASSWORD="
for /f %%p in ('powershell -NoProfile -Command "$b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [BitConverter]::ToString($b).Replace('-', '')"') do set "PASSWORD=%%p"
if not defined PASSWORD exit /b 1
REM The empty line keeps the password apart from a last line without a line break.
>>".env" echo.
>>".env" echo POSTGRES_PASSWORD=%PASSWORD%
set "PASSWORD="
call :has_password
if errorlevel 1 exit /b 1
echo Created a database password in the file .env. Keep this file.
exit /b 0

:start
REM Start the containers and wait until the sign-in page answers. Docker builds Turned if it has not been built yet.
echo Starting Turned. The first time takes several minutes.
docker compose up -d --remove-orphans --wait --wait-timeout 600
exit /b %errorlevel%

:first_account
REM Create the first account as administrator, if there is no account yet.
set "ACCOUNTS="
for /f %%n in ('docker compose exec -T datenbank psql -U postgres -tAc "select count(*) from person"') do set "ACCOUNTS=%%n"
if not defined ACCOUNTS exit /b 1
if not "%ACCOUNTS%"=="0" exit /b 0
echo.
echo Create your account. It gets the administrator role. Choose a username.
:first_account_name
call :ask_name
docker compose exec turned npm run konto:anlegen -- "%ACCOUNT%" --administrator
if not errorlevel 1 goto first_account_done
echo That did not work, see the message above. Choose another username.
goto first_account_name
:first_account_done
echo.
echo "Startpasswort" is your start password. Write it down, it appears only once.
echo Then press any key to open Turned.
pause >nul
exit /b 0

:ask_name
REM Ask for a username until one is given.
set "ACCOUNT="
set /p "ACCOUNT=Username: "
if not defined ACCOUNT goto ask_name
REM A quotation mark would end the name early in the commands above. Turned checks all other characters itself.
set "ACCOUNT=%ACCOUNT:"=%"
if not defined ACCOUNT goto ask_name
exit /b 0

:open_browser
REM Open Turned in the browser, on the port that Docker uses.
set "PORT="
for /f "tokens=2 delims=:" %%p in ('docker compose port turned 3000') do set "PORT=%%p"
start "" "http://localhost:%PORT%"
echo Turned is running: http://localhost:%PORT%
exit /b 0

REM ---------- Messages ----------

:not_unpacked
echo The file compose.yaml is missing next to this script. Unpack the whole ZIP first:
echo right-click the ZIP, then "Extract All". Then open start-turned.bat in the new folder.
pause
exit /b 1

:no_docker
echo Docker is missing. Install Docker Desktop, then open this file again:
echo https://www.docker.com/products/docker-desktop/
pause
exit /b 1

:docker_stopped
echo Docker does not answer. Start Docker Desktop, wait until it is running, then open this file again.
pause
exit /b 1

:no_compose
echo Docker Compose cannot read compose.yaml. Update Docker Desktop, Turned needs Docker Compose 2.24 or later.
pause
exit /b 1

:password_missing
echo Turned already has a database, but the file .env contains no POSTGRES_PASSWORD.
echo If you moved Turned to a new folder, copy .env from the old one.
echo Otherwise see "Changing the database password" in docs/docker.md.
pause
exit /b 1

:failed
echo.
echo [Error] That did not work, see the messages above. Messages of the server: docker compose logs turned
pause
exit /b 1

:end
pause
exit /b 0
