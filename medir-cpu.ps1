<#
.SYNOPSIS
  Mide el uso del procesador del server: total, Docker, cada programa de vigilancia
  y los programas de Windows que más usan.

.DESCRIPTION
  Lo corre Windows cada minuto (tarea "Vigilancia - medir CPU", la crea instalar.ps1).
  Compara dos lecturas separadas por unos segundos, así no depende de un pico.
  Todo se guarda como porcentaje del server completo (100 = todos los núcleos ocupados).
  El Administrador de tareas puede mostrar un total más alto: suma la velocidad turbo.
  Deja la última medida en avisos-datos\cpu.json y la historia de 24 horas en
  avisos-datos\cpu-historial.csv (hora,total,docker). La app lo muestra en Estado.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\medir-cpu.ps1 -Mostrar
#>
[CmdletBinding()]
param(
    [int]$Segundos = 10,
    [switch]$Mostrar
)

$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot
# Los decimales siempre con punto, sin importar el idioma de Windows.
$punto = [Globalization.CultureInfo]::InvariantCulture
$sinBom = New-Object Text.UTF8Encoding $false

$datos = Join-Path $PSScriptRoot 'avisos-datos'
if (-not (Test-Path $datos)) { New-Item -ItemType Directory -Path $datos | Out-Null }

function Get-Lectura {
    $total = Get-CimInstance Win32_PerfRawData_PerfOS_Processor -Filter "Name='_Total'"
    $programas = @{}
    # Se usan los contadores de Windows y no Get-Process, que no puede leer vmmemWSL (Docker).
    foreach ($p in Get-CimInstance Win32_PerfRawData_PerfProc_Process) {
        # Id 0 es el tiempo libre y el total. Si hay varios iguales, Windows les agrega #1, #2...
        if ($p.IDProcess -ne 0) { $programas["$($p.IDProcess)|$($p.Name -replace '#\d+$', '')"] = [double]$p.PercentProcessorTime / 1e7 }
    }
    [pscustomobject]@{
        Libre     = [double]$total.PercentProcessorTime
        Reloj     = [double]$total.Timestamp_Sys100NS
        Programas = $programas
    }
}

function Get-Contenedor([int]$Nucleos, [int]$EsperaMs = 20000) {
    # Si Docker está trabado, "docker stats" no vuelve nunca: se corta a los 20 segundos.
    $docker = Get-Command docker -ErrorAction SilentlyContinue
    if (-not $docker) { return $null }
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = $docker.Source
    $info.Arguments = 'stats --no-stream --format "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}"'
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $proceso = [Diagnostics.Process]::Start($info)
    $salida = $proceso.StandardOutput.ReadToEndAsync()
    if (-not $proceso.WaitForExit($EsperaMs)) {
        $proceso.Kill()
        return $null
    }
    if ($proceso.ExitCode -ne 0) { return $null }
    $lista = @()
    foreach ($linea in $salida.Result -split "`r?`n") {
        $partes = $linea -split '\|'
        if ($partes.Count -lt 3) { continue }
        $cpu = 0.0
        # Docker cuenta 100% por núcleo; se pasa a porcentaje del server completo.
        [void][double]::TryParse($partes[1].Trim().TrimEnd('%'), [Globalization.NumberStyles]::Float, $punto, [ref]$cpu)
        $lista += [pscustomobject]@{
            name = $partes[0].Trim()
            cpu  = [math]::Round($cpu / $Nucleos, 1)
            mem  = ($partes[2] -split '/')[0].Trim()
        }
    }
    return , $lista
}

$nucleos = [Environment]::ProcessorCount
$antes = Get-Lectura
Start-Sleep -Seconds $Segundos
$despues = Get-Lectura

$intervalo = $despues.Reloj - $antes.Reloj
if ($intervalo -le 0) { exit 1 }
$cpu = [math]::Round([math]::Max(0, [math]::Min(100, 100 * (1 - ($despues.Libre - $antes.Libre) / $intervalo))), 1)
$segundosReales = $intervalo / 1e7

$suma = @{}
foreach ($clave in $despues.Programas.Keys) {
    if (-not $antes.Programas.ContainsKey($clave)) { continue }
    $nombre = ($clave -split '\|', 2)[1]
    $suma[$nombre] = [double]$suma[$nombre] + ($despues.Programas[$clave] - $antes.Programas[$clave])
}
$programas = @($suma.GetEnumerator() | ForEach-Object {
        [pscustomobject]@{ name = $_.Key; cpu = [math]::Round(100 * $_.Value / ($segundosReales * $nucleos), 1) }
    } | Sort-Object cpu -Descending)
# vmmem / vmmemWSL es la máquina de Linux donde corre todo Docker.
$docker = 0.0
foreach ($p in $programas) { if ($p.name -match '^vmmem') { $docker += $p.cpu } }
$docker = [math]::Round($docker, 1)
$principales = @($programas | Where-Object { $_.cpu -ge 0.5 -and $_.name -notmatch '^vmmem' } | Select-Object -First 6)

$so = Get-CimInstance Win32_OperatingSystem
$memoria = [math]::Round(100 * (1 - $so.FreePhysicalMemory / $so.TotalVisibleMemorySize))

$contenedores = Get-Contenedor -Nucleos $nucleos
$ahora = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$medida = [ordered]@{
    at         = $ahora
    cores      = $nucleos
    cpu        = $cpu
    mem        = $memoria
    docker     = $docker
    dockerOk   = ($null -ne $contenedores)
    containers = @($contenedores | Where-Object { $_ } | Sort-Object cpu -Descending)
    programs   = $principales
}

# Se escribe aparte y se reemplaza, para que nadie lea el archivo a medias.
$destino = Join-Path $datos 'cpu.json'
[IO.File]::WriteAllText("$destino.tmp", (ConvertTo-Json -InputObject $medida -Depth 4), $sinBom)
Move-Item -Path "$destino.tmp" -Destination $destino -Force

$historial = Join-Path $datos 'cpu-historial.csv'
$desde = $ahora - 86400
$lineas = @()
if (Test-Path $historial) {
    $lineas = @(Get-Content $historial | Where-Object { $_ -match '^(\d+),' -and [long]$Matches[1] -ge $desde })
}
$lineas += [string]::Format($punto, '{0},{1},{2}', $ahora, $cpu, $docker)
[IO.File]::WriteAllLines("$historial.tmp", [string[]]$lineas, $sinBom)
Move-Item -Path "$historial.tmp" -Destination $historial -Force

if ($Mostrar) {
    Write-Host "Procesador: $cpu% de $nucleos núcleos (Docker: $docker%). Memoria: $memoria%"
    if ($null -eq $contenedores) { Write-Host 'Docker no respondió.' -ForegroundColor Yellow }
    $medida.containers | Format-Table -AutoSize | Out-String | Write-Host
    $medida.programs | Format-Table -AutoSize | Out-String | Write-Host
}
exit 0
