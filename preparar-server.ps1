<#
.SYNOPSIS
  Prepara el server Windows para el cuarto de vigilancia (se corre una sola vez).

.DESCRIPTION
  Instala con winget lo que falte: WSL 2, Docker Desktop, Git y Tailscale.
  Después baja el repo a C:\Vigilancia. Hay que correrlo en PowerShell como administrador.
  Si pide reiniciar, reiniciá y volvé a correrlo: sigue desde donde quedó.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\preparar-server.ps1
#>
[CmdletBinding()]
param(
    [string]$Carpeta = 'C:\Vigilancia'
)

# 'Continue' y no 'Stop': en Windows PowerShell 5.1, cualquier texto que un programa
# (wsl, winget, git, docker) escriba en stderr corta el script aunque haya salido bien.
# Por eso se revisa $LASTEXITCODE después de cada comando.
$ErrorActionPreference = 'Continue'

function Write-Paso([string]$Texto) {
    Write-Host ""
    Write-Host "==> $Texto" -ForegroundColor Cyan
}

function Update-RutaSistema {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' +
                [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Install-ConWinget([string]$Id, [string]$Nombre) {
    $lista = winget list --id $Id --exact --accept-source-agreements 2>$null | Out-String
    if ($lista -match [regex]::Escape($Id)) {
        Write-Host "$Nombre ya está instalado."
        return
    }
    Write-Host "Instalando $Nombre..."
    winget install --id $Id --exact --silent --accept-package-agreements --accept-source-agreements
    if ($LASTEXITCODE -ne 0) { throw "No se pudo instalar $Nombre (winget devolvió $LASTEXITCODE)." }
}

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
    Write-Host 'Abrí PowerShell como administrador (clic derecho > Ejecutar como administrador) y corré de nuevo.' -ForegroundColor Red
    exit 1
}
if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Write-Host 'Falta winget. Instalá "Instalador de aplicación" desde Microsoft Store y corré de nuevo.' -ForegroundColor Red
    exit 1
}

Write-Paso 'WSL 2 (lo necesita Docker Desktop)'
$reiniciar = $false
& wsl.exe --status *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Instalando WSL 2...'
    & wsl.exe --install --no-distribution
    if ($LASTEXITCODE -ne 0) { throw "No se pudo instalar WSL (devolvió $LASTEXITCODE)." }
    $reiniciar = $true
} else {
    Write-Host 'WSL ya está listo.'
}

Write-Paso 'Programas'
Install-ConWinget 'Git.Git' 'Git'
Install-ConWinget 'Tailscale.Tailscale' 'Tailscale'
Install-ConWinget 'Docker.DockerDesktop' 'Docker Desktop'
Update-RutaSistema

if ($reiniciar) {
    Write-Paso 'Hace falta reiniciar'
    Write-Host 'Reiniciá el server y volvé a correr este mismo script para terminar.' -ForegroundColor Yellow
    exit 0
}

Write-Paso "Bajando el repo a $Carpeta"
if (Test-Path (Join-Path $Carpeta '.git')) {
    git -C $Carpeta pull --ff-only
} else {
    git clone https://github.com/elperezosodigital/Vigilancia.git $Carpeta
}
if ($LASTEXITCODE -ne 0) { throw 'No se pudo bajar el repo.' }

Write-Paso 'Listo. Falta hacer a mano:'
Write-Host '1. Abrí Docker Desktop una vez, aceptá los términos y en Settings > General marcá "Start Docker Desktop when you sign in".'
Write-Host '2. Abrí Tailscale desde el menú Inicio y entrá con tu cuenta.'
Write-Host "3. Seguí con el paso 2 de los pendientes: completar $Carpeta\.env"
