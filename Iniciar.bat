@echo off
title Sistema de Asistencia - Mariscal Caceres
color 0b


echo   INICIANDO SISTEMA DE ASISTENCIA 

:: 1. Iniciar el Servidor (Backend)
echo Iniciando Servidor Node.js...
start cmd /k "cd servidor && node index.js"

:: 2. Iniciar el Cliente (Frontend Angular)
echo Iniciando Interfaz Angular...
start cmd /k "cd cliente && ng serve --open"

echo.
echo   EL SISTEMA SE ESTA EJECUTANDO...

pause