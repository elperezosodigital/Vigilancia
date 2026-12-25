<#
.SYNOPSIS
  Instala o actualiza el cuarto de vigilancia en el server Windows.

.DESCRIPTION
  Revisa que esté Docker Desktop, crea el .env si falta, valida la configuración,
  descarga las imágenes y levanta Frigate, Wyze Bridge y Eufy Bridge.
  La primera vez muestra la clave del usuario admin de Frigate.

.PARAMETER SoloRevisar
  Solo valida los archivos, sin descargar ni levantar nada (lo usa la prueba de GitHub).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\instalar.ps1
#>
[CmdletBinding()]
param(
    [switch]$SoloRevisar,
    # Lo usa actualizar.ps1: no abre el Bloc de notas ni espera respuestas.
    [switch]$Automatico
)

# 'Continue' y no 'Stop': en Windows PowerShell 5.1, cualquier texto que un programa
# (wsl, winget, git, docker) escriba en stderr corta el script aunque haya salido bien.
# Por eso se revisa $LASTEXITCODE después de cada comando.
$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot

function Write-Paso([string]$Texto) {
    Write-Host ""
    Write-Host "==> $Texto" -ForegroundColor Cyan
}

function Stop-ConError([string]$Texto) {
    Write-Host ""
    Write-Host "ERROR: $Texto" -ForegroundColor Red
    exit 1
}

Write-Paso 'Revisando Docker'
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Stop-ConError 'No encuentro Docker. Instalá Docker Desktop y volvé a correr este script.'
}
docker compose version | Out-Host
if ($LASTEXITCODE -ne 0) { Stop-ConError 'Docker Compose no responde.' }

Write-Paso 'Revisando el archivo .env'
if (-not (Test-Path '.env')) {
    Copy-Item '.env.example' '.env'
    if ($SoloRevisar) {
        Write-Host 'Se creó .env desde .env.example para la revisión.'
    } else {
        Write-Host 'Creé el archivo .env. Completalo con tus claves y volvé a correr el script.' -ForegroundColor Yellow
        if (-not $Automatico) { notepad .env }
        exit 0
    }
}

$faltan = @()
$conEufy = $false
foreach ($linea in Get-Content '.env') {
    if ($linea -match '^(WYZE_EMAIL|WYZE_API_ID|WYZE_API_KEY)=\s*$') {
        $faltan += $Matches[1]
    }
    if ($linea -match '^EUFY_EMAIL=\s*\S') { $conEufy = $true }
}
# Eufy es opcional: el puente solo arranca si hay cuenta Eufy en .env.
if ($conEufy) {
    $env:COMPOSE_PROFILES = 'eufy'
    Write-Host 'Cuenta Eufy encontrada: se va a levantar Eufy Bridge.'
} else {
    Remove-Item Env:COMPOSE_PROFILES -ErrorAction SilentlyContinue
    Write-Host 'Sin cuenta Eufy en .env: Eufy Bridge queda apagado (las Eufy se siguen viendo en su app).'
}
if ($faltan.Count -gt 0) {
    $msg = "Faltan datos en .env: $($faltan -join ', ')"
    if ($SoloRevisar) { Write-Host $msg -ForegroundColor Yellow } else { Stop-ConError $msg }
}

Write-Paso 'Validando docker-compose.yml'
docker compose config --quiet
if ($LASTEXITCODE -ne 0) { Stop-ConError 'docker-compose.yml tiene un error.' }

Write-Paso 'IP de Tailscale para el video en vivo'
$ipTailscale = $null
if (Get-Command tailscale -ErrorAction SilentlyContinue) {
    $ipTailscale = (& tailscale ip -4 2>$null | Select-Object -First 1)
    if ($ipTailscale) { $ipTailscale = $ipTailscale.Trim() }
}
if ($ipTailscale -match '^100\.\d+\.\d+\.\d+$') {
    $clave = 'FRIGATE_GO2RTC_WEBRTC_CANDIDATE_INTERNAL'
    $valor = "${ipTailscale}:8555"
    $lineas = @(Get-Content '.env')
    if ($lineas -match "^$clave=") {
        $lineas = $lineas -replace "^$clave=.*", "$clave=$valor"
    } else {
        $lineas += "$clave=$valor"
    }
    [IO.File]::WriteAllLines((Join-Path $PWD '.env'), [string[]]$lineas, (New-Object Text.UTF8Encoding $false))
    Write-Host "Usando $valor"
} elseif (-not $SoloRevisar) {
    Write-Host 'No encontré la IP de Tailscale. Abrí Tailscale, entrá con tu cuenta y corré el script de nuevo.' -ForegroundColor Yellow
}
# Zona horaria para los avisos (resumen del día y horas de silencio).
$zonas = @{
    'Eastern Standard Time' = 'America/New_York'; 'Central Standard Time' = 'America/Chicago'
    'Mountain Standard Time' = 'America/Denver'; 'US Mountain Standard Time' = 'America/Phoenix'
    'Pacific Standard Time' = 'America/Los_Angeles'; 'Alaska Standard Time' = 'America/Anchorage'
    'Hawaiian Standard Time' = 'Pacific/Honolulu'; 'Central America Standard Time' = 'America/Costa_Rica'
    'SA Pacific Standard Time' = 'America/Bogota'; 'Central Standard Time (Mexico)' = 'America/Mexico_City'
    'Argentina Standard Time' = 'America/Argentina/Buenos_Aires'; 'Romance Standard Time' = 'Europe/Madrid'
}
$zona = $zonas[[TimeZoneInfo]::Local.Id]
$lineas = @(Get-Content '.env')
if ($zona -and -not ($lineas -match '^TZ=\S')) {
    if ($lineas -match '^TZ=') { $lineas = $lineas -replace '^TZ=.*', "TZ=$zona" } else { $lineas += "TZ=$zona" }
    [IO.File]::WriteAllLines((Join-Path $PWD '.env'), [string[]]$lineas, (New-Object Text.UTF8Encoding $false))
    Write-Host "Zona horaria: $zona"
}

# config.yml es del server (la app guarda ahí nombres y grupos), así que no está en el repo.
# La primera vez se arma con la configuración inicial.
$configYml = Join-Path 'config' 'config.yml'
if (-not (Test-Path $configYml)) {
    Copy-Item (Join-Path 'config' 'config.inicial.yml') $configYml
    Write-Host 'Creé config\config.yml con las cámaras Wyze. Los nombres y grupos se cambian desde la app.'
}
foreach ($carpeta in @('media', 'wyze-bridge', 'eufy-bridge', 'avisos-datos', 'grabaciones')) {
    if (-not (Test-Path $carpeta)) { New-Item -ItemType Directory -Path $carpeta | Out-Null }
}

if ($SoloRevisar) {
    Write-Paso 'Revisión terminada sin errores'
    exit 0
}

Write-Paso 'Descargando imágenes'
docker compose pull
if ($LASTEXITCODE -ne 0) { Stop-ConError 'No se pudieron descargar las imágenes. Revisá internet y que Docker Desktop esté abierto.' }

Write-Paso 'Levantando el cuarto de vigilancia'
docker compose up -d
if ($LASTEXITCODE -ne 0) { Stop-ConError 'No se pudo levantar. Mirá: docker compose logs' }

Write-Paso 'Esperando a Frigate'
$listo = $false
for ($i = 0; $i -lt 60; $i++) {
    docker compose exec -T frigate curl -sf http://127.0.0.1:5000/api/version 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { $listo = $true; break }
    Start-Sleep -Seconds 5
}
if (-not $listo) { Stop-ConError 'Frigate no arrancó en 5 minutos. Mirá: docker compose logs frigate' }

$clave = docker compose logs frigate 2>$null | Select-String -Context 0, 4 'default user'
if ($clave) {
    Write-Paso 'Usuario admin creado (anotá la clave, se muestra una sola vez)'
    $clave | Out-Host
}

if (-not $Automatico) {
Write-Paso 'Actualización automática cada 5 minutos'
$tarea = 'Vigilancia - actualizar'
$script = Join-Path $PSScriptRoot 'actualizar.ps1'
$conhost = Join-Path $env:WINDIR 'System32\conhost.exe'
# conhost --headless corre PowerShell sin que aparezca ninguna ventana (Windows 11).
if (Test-Path $conhost) {
    $accion = New-ScheduledTaskAction -Execute $conhost -WorkingDirectory $PSScriptRoot `
        -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$script`""
} else {
    $accion = New-ScheduledTaskAction -Execute 'powershell.exe' -WorkingDirectory $PSScriptRoot `
        -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
}
$disparo = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$quien = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Highest
$ajustes = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $tarea -Action $accion -Trigger $disparo -Principal $quien -Settings $ajustes -Force | Out-Null
if ($?) { Write-Host 'Listo: el server busca cambios en GitHub cada 5 minutos (registro en logs\actualizar.log).' }
else { Write-Host 'No pude crear la tarea de actualización automática.' -ForegroundColor Yellow }
}

# Medición del procesador, cada minuto. También se crea en las actualizaciones automáticas.
$tareaCpu = 'Vigilancia - medir CPU'
if (-not (Get-ScheduledTask -TaskName $tareaCpu -ErrorAction SilentlyContinue)) {
    Write-Paso 'Medición del procesador cada minuto'
    $scriptCpu = Join-Path $PSScriptRoot 'medir-cpu.ps1'
    $conhostCpu = Join-Path $env:WINDIR 'System32\conhost.exe'
    if (Test-Path $conhostCpu) {
        $accionCpu = New-ScheduledTaskAction -Execute $conhostCpu -WorkingDirectory $PSScriptRoot `
            -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$scriptCpu`""
    } else {
        $accionCpu = New-ScheduledTaskAction -Execute 'powershell.exe' -WorkingDirectory $PSScriptRoot `
            -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$scriptCpu`""
    }
    $disparoCpu = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
    $quienCpu = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Highest
    $ajustesCpu = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 3) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $tareaCpu -Action $accionCpu -Trigger $disparoCpu -Principal $quienCpu -Settings $ajustesCpu -Force | Out-Null
    if ($?) { Write-Host 'Listo: el uso del procesador se ve en la app, en Estado.' }
    else { Write-Host 'No pude crear la tarea que mide el procesador.' -ForegroundColor Yellow }
}

Write-Paso 'Listo'
Write-Host 'Frigate:            https://localhost:8971'
Write-Host 'Panel Wyze Bridge:  http://localhost:5080'
if ($conEufy) { Write-Host 'Panel Eufy (series): http://localhost:1984' }
Write-Host ''
if (Get-Command tailscale -ErrorAction SilentlyContinue) {
    # Los avisos al teléfono se publican en la misma dirección, en /avisos.
    & tailscale serve --bg --set-path /avisos http://127.0.0.1:5010 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { Write-Host 'Avisos al teléfono publicados en /avisos de tu dirección de Tailscale.' }
    else { Write-Host 'No pude publicar los avisos. Corré:  tailscale serve --bg --set-path /avisos http://127.0.0.1:5010' -ForegroundColor Yellow }

    # Vigilancia completa en el puerto 8443: la dirección sola puede ser de otro programa
    # del server, y esa no se toca. La app busca este puerto por su cuenta.
    $ocupado = $null
    try {
        $serve = (& tailscale serve status --json 2>$null) -join "`n" | ConvertFrom-Json
        foreach ($sitio in $serve.Web.PSObject.Properties) {
            if ($sitio.Name -like '*:8443') { $ocupado = $sitio.Value.Handlers.'/'.Proxy }
        }
    } catch { }
    if ($ocupado -and $ocupado -notlike '*:8971') {
        Write-Host "El puerto 8443 de Tailscale ya lo usa otro programa ($ocupado): no lo toqué." -ForegroundColor Yellow
    } else {
        & tailscale serve --bg --https=8443 https+insecure://localhost:8971 2>$null | Out-Null
        $bien = $LASTEXITCODE -eq 0
        & tailscale serve --bg --https=8443 --set-path /avisos http://127.0.0.1:5010 2>$null | Out-Null
        if ($bien -and $LASTEXITCODE -eq 0) { Write-Host 'Dirección para la app: la de este server en Tailscale (https://<server>.<tu-red>.ts.net).' }
        else { Write-Host 'No pude publicar Vigilancia. Corré:  tailscale serve --bg --https=8443 https+insecure://localhost:8971' -ForegroundColor Yellow }
    }
}
