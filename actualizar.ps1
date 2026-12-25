<#
.SYNOPSIS
  Busca cambios en el repo y actualiza el cuarto de vigilancia solo si hace falta.

.DESCRIPTION
  Lo corre Windows cada 5 minutos (tarea "Vigilancia - actualizar", la crea instalar.ps1).
  Si no hay nada nuevo en GitHub, termina sin tocar nada.
  Si hay cambios:
    - solo en la app o en textos: baja los archivos y listo (no reinicia nada);
    - en el programa de avisos: reinicia solo ese programa (unos segundos);
    - en docker-compose.yml o instalar.ps1: corre instalar.ps1, que solo recrea
      los programas que cambiaron. Frigate sigue grabando si no le tocó.
  Deja un registro en logs\actualizar.log.

.PARAMETER Prueba
  Solo revisa si hay cambios, sin bajarlos (lo usa la prueba de GitHub).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\actualizar.ps1
#>
[CmdletBinding()]
param(
    [switch]$Prueba
)

$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot

$carpetaLogs = Join-Path $PSScriptRoot 'logs'
if (-not (Test-Path $carpetaLogs)) { New-Item -ItemType Directory -Path $carpetaLogs | Out-Null }
$log = Join-Path $carpetaLogs 'actualizar.log'

function Write-Log([string]$Texto) {
    $linea = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Texto
    Write-Host $linea
    Add-Content -Path $log -Value $linea -Encoding UTF8
}

# Que no corran dos a la vez (si una actualización tarda más de 5 minutos).
$candado = Join-Path $carpetaLogs 'actualizar.lock'
if ((Test-Path $candado) -and ((Get-Item $candado).LastWriteTime -gt (Get-Date).AddMinutes(-30))) {
    exit 0
}
Set-Content -Path $candado -Value $PID

try {
    $rama = (git rev-parse --abbrev-ref HEAD 2>$null | Out-String).Trim()
    if (-not $rama -or $rama -eq 'HEAD') { $rama = 'main' }
    git fetch -q origin $rama 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Log 'Sin conexión con GitHub; se reintenta en 5 minutos.'
        exit 0
    }
    $local = (git rev-parse HEAD | Out-String).Trim()
    $remoto = (git rev-parse "origin/$rama" | Out-String).Trim()
    if ($local -eq $remoto) {
        if ($Prueba) { Write-Host 'Sin cambios.' }
        exit 0
    }

    $cambios = @(git diff --name-only $local $remoto)
    Write-Log ("Cambios nuevos ({0} archivos): {1}" -f $cambios.Count, (($cambios | Select-Object -First 8) -join ', '))
    if ($Prueba) { exit 0 }

    git merge -q --ff-only "origin/$rama" 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Log 'No pude bajar los cambios: hay archivos tocados a mano en C:\Vigilancia. Mirá: git status'
        exit 1
    }

    $tocaServicios = $cambios | Where-Object { $_ -match '^(docker-compose\.yml|instalar\.ps1|medir-cpu\.ps1|\.env\.example)$' }
    $tocaAvisos = $cambios | Where-Object { $_ -match '^avisos/' }

    if ($tocaServicios) {
        Write-Log 'Cambió la instalación: corro instalar.ps1 (solo se recrean los programas que cambiaron).'
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'instalar.ps1') -Automatico *>> $log
        Write-Log ("instalar.ps1 terminó con código {0}." -f $LASTEXITCODE)
        if ($tocaAvisos) { docker compose restart avisos *>> $log }
    } elseif ($tocaAvisos) {
        docker compose restart avisos *>> $log
        Write-Log 'Programa de avisos reiniciado.'
    } else {
        Write-Log 'Solo cambiaron la app o textos: no hace falta reiniciar nada.'
    }
} finally {
    Remove-Item $candado -ErrorAction SilentlyContinue
    # El registro guarda las últimas 500 líneas.
    if (Test-Path $log) {
        $lineas = @(Get-Content $log)
        if ($lineas.Count -gt 500) { $lineas | Select-Object -Last 500 | Set-Content $log -Encoding UTF8 }
    }
}
