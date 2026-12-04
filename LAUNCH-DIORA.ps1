<#
.SYNOPSIS
    DIORA - One-Click Local Development Launcher & Process Manager (Windows 10/11)

.DESCRIPTION
    Validates prerequisites, installs missing dependencies only when needed, verifies
    MongoDB configuration without exposing secrets, checks port availability, launches
    dedicated titled Backend and Frontend terminal windows with timestamped logs, waits
    for genuine API + DB + Frontend readiness, opens the storefront in the default
    browser, and supports surgical PID-tree shutdown without affecting unrelated Node.js
    processes.
#>

[CmdletBinding()]
param(
    [ValidateSet('Start', 'Stop', 'Status', 'RunBackend', 'RunFrontend')]
    [string]$Action = 'Start',

    [switch]$NoBrowser
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Continue'

# ---------------------------------------------------------------------------
# Project Paths & Dynamic Configuration Discovery
# ---------------------------------------------------------------------------
$ProjectRoot   = Split-Path -Parent $MyInvocation.MyCommand.Path
$ServerDir     = Join-Path $ProjectRoot 'server'
$ClientDir     = Join-Path $ProjectRoot 'client'
$LogsDir       = Join-Path $ProjectRoot 'logs'
$LauncherLog   = Join-Path $LogsDir 'launcher.log'
$BackendLog    = Join-Path $LogsDir 'backend.log'
$FrontendLog   = Join-Path $LogsDir 'frontend.log'
$PidStateFile  = Join-Path $LogsDir '.diora-pids.json'

if (-not (Test-Path $LogsDir)) {
    New-Item -ItemType Directory -Path $LogsDir -Force | Out-Null
}

function Strip-Ansi {
    param([string]$Text)
    if ($null -eq $Text) { return '' }
    return [regex]::Replace($Text, '\x1B\[[0-9;?]*[ -/]*[@-~]', '')
}

function Write-Log {
    param(
        [string]$Message,
        [ValidateSet('INFO', 'WARN', 'ERROR', 'SUCCESS')]
        [string]$Level = 'INFO',
        [string]$FilePath = $LauncherLog
    )
    $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    $clean = Strip-Ansi $Message
    $entry = "[$ts] [$Level] $clean"
    try {
        Add-Content -Path $FilePath -Value $entry -Encoding UTF8
    } catch {
        # Ignore transient file contention on log writes
    }
}

function Read-DotEnvMap {
    param([string]$EnvPath)
    $map = @{}
    if (-not (Test-Path $EnvPath)) { return $map }
    foreach ($rawLine in (Get-Content -Path $EnvPath -ErrorAction SilentlyContinue)) {
        $line = $rawLine.Trim()
        if ([string]::IsNullOrWhiteSpace($line) -or $line.StartsWith('#')) { continue }
        $idx = $line.IndexOf('=')
        if ($idx -gt 0) {
            $k = $line.Substring(0, $idx).Trim()
            $v = $line.Substring($idx + 1).Trim()
            if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
                $v = $v.Substring(1, $v.Length - 2)
            }
            $map[$k] = $v
        }
    }
    return $map
}

function Get-ConfiguredPorts {
    $serverEnv = Read-DotEnvMap (Join-Path $ServerDir '.env')
    $backendPort = 5000
    if ($serverEnv.ContainsKey('PORT') -and ($serverEnv['PORT'] -match '^\d+$')) {
        $backendPort = [int]$serverEnv['PORT']
    }

    $frontendPort = 5173
    $viteConfigPath = Join-Path $ClientDir 'vite.config.js'
    if (Test-Path $viteConfigPath) {
        $viteText = Get-Content -Path $viteConfigPath -Raw -ErrorAction SilentlyContinue
        if ($viteText -match 'server\s*:\s*\{[\s\S]*?port\s*:\s*(\d+)') {
            $frontendPort = [int]$Matches[1]
        }
    }

    return @{
        BackendPort  = $backendPort
        FrontendPort = $frontendPort
        BackendUrl   = "http://localhost:$backendPort"
        HealthUrl    = "http://localhost:$backendPort/api/health"
        FrontendUrl  = "http://localhost:$frontendPort"
        AdminUrl     = "http://localhost:$frontendPort/admin/login"
    }
}

$Config = Get-ConfiguredPorts

# ---------------------------------------------------------------------------
# UI Helpers (DIORA Luxury Branding)
# ---------------------------------------------------------------------------
function Show-Banner {
    Write-Host ''
    Write-Host '========================================' -ForegroundColor DarkYellow
    Write-Host '           DIORA' -ForegroundColor Yellow
    Write-Host '   HANDCRAFTED JEWELLERY & ACCESSORIES' -ForegroundColor White
    Write-Host '========================================' -ForegroundColor DarkYellow
    Write-Host ''
    Write-Host 'Premium E-commerce Platform' -ForegroundColor Gray
    Write-Host 'Local Development Environment' -ForegroundColor DarkGray
    Write-Host ''
}

function Write-StatusLine {
    param(
        [string]$Label,
        [string]$Text,
        [string]$Color = 'White'
    )
    Write-Host ("  {0,-11}: " -f $Label) -NoNewline -ForegroundColor DarkYellow
    Write-Host $Text -ForegroundColor $Color
}

# ---------------------------------------------------------------------------
# Dedicated Server Runner Modes (Invoked in Separate Titled Windows)
# ---------------------------------------------------------------------------
function Invoke-BackendRunner {
    try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
    $Host.UI.RawUI.WindowTitle = 'DIORA - BACKEND SERVER'
    Write-Host '========================================' -ForegroundColor DarkYellow
    Write-Host '  DIORA - BACKEND SERVER (Express API)' -ForegroundColor Yellow
    Write-Host "  Port: $($Config.BackendPort) | Health: $($Config.HealthUrl)" -ForegroundColor Gray
    Write-Host "  Log : $BackendLog" -ForegroundColor DarkGray
    Write-Host '========================================' -ForegroundColor DarkYellow
    Write-Host ''

    Write-Log "========== DIORA BACKEND SESSION STARTED (PID $PID) ==========" 'INFO' $BackendLog

    Set-Location -Path $ServerDir
    $pkg = Get-Content (Join-Path $ServerDir 'package.json') -Raw | ConvertFrom-Json
    $scriptName = 'start'
    if ($pkg.scripts.PSObject.Properties.Name -contains 'dev') {
        $scriptName = 'dev'
    }

    Write-Host "Running: npm run $scriptName" -ForegroundColor DarkGray
    Write-Log "Executing npm run $scriptName in $ServerDir" 'INFO' $BackendLog

    & npm run $scriptName 2>&1 | ForEach-Object {
        $line = "$($_)"
        Write-Host $line
        $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
        $clean = Strip-Ansi $line
        try { Add-Content -Path $BackendLog -Value "[$ts] $clean" -Encoding UTF8 } catch {}
    }

    $code = $LASTEXITCODE
    Write-Host ''
    if ($code -ne 0) {
        Write-Host "[ERROR] DIORA Backend Server exited with code $code." -ForegroundColor Red
        Write-Host "Review full diagnostics in: $BackendLog" -ForegroundColor Yellow
        Write-Log "Backend process exited unexpectedly with exit code $code." 'ERROR' $BackendLog
    } else {
        Write-Host 'DIORA Backend Server stopped cleanly.' -ForegroundColor Yellow
        Write-Log 'Backend process stopped cleanly.' 'INFO' $BackendLog
    }
}

function Invoke-FrontendRunner {
    try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
    $Host.UI.RawUI.WindowTitle = 'DIORA - FRONTEND SERVER'
    Write-Host '========================================' -ForegroundColor DarkYellow
    Write-Host '  DIORA - FRONTEND SERVER (React + Vite)' -ForegroundColor Yellow
    Write-Host "  URL : $($Config.FrontendUrl)" -ForegroundColor Gray
    Write-Host "  Log : $FrontendLog" -ForegroundColor DarkGray
    Write-Host '========================================' -ForegroundColor DarkYellow
    Write-Host ''

    Write-Log "========== DIORA FRONTEND SESSION STARTED (PID $PID) ==========" 'INFO' $FrontendLog

    Set-Location -Path $ClientDir
    Write-Host 'Running: npm run dev' -ForegroundColor DarkGray
    Write-Log "Executing npm run dev in $ClientDir" 'INFO' $FrontendLog

    & npm run dev 2>&1 | ForEach-Object {
        $line = "$($_)"
        Write-Host $line
        $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
        $clean = Strip-Ansi $line
        try { Add-Content -Path $FrontendLog -Value "[$ts] $clean" -Encoding UTF8 } catch {}
    }

    $code = $LASTEXITCODE
    Write-Host ''
    if ($code -ne 0) {
        Write-Host "[ERROR] DIORA Frontend Server exited with code $code." -ForegroundColor Red
        Write-Host "Review full diagnostics in: $FrontendLog" -ForegroundColor Yellow
        Write-Log "Frontend process exited unexpectedly with exit code $code." 'ERROR' $FrontendLog
    } else {
        Write-Host 'DIORA Frontend Server stopped cleanly.' -ForegroundColor Yellow
        Write-Log 'Frontend process stopped cleanly.' 'INFO' $FrontendLog
    }
}

# ---------------------------------------------------------------------------
# Process, Port & Health Helpers
# ---------------------------------------------------------------------------
function Get-ListeningPortInfo {
    param([int]$Port)
    try {
        $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($conn) {
            $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
            return [PSCustomObject]@{
                InUse       = $true
                Pid         = $conn.OwningProcess
                ProcessName = if ($proc) { $proc.ProcessName } else { 'Unknown' }
            }
        }
    } catch {
        # Fallback to netstat on restricted systems
        $netstat = netstat -ano | Select-String ":$Port\s+.*LISTENING\s+(\d+)"
        if ($netstat) {
            $owningPid = [int]($netstat.Matches[0].Groups[1].Value)
            $proc = Get-Process -Id $owningPid -ErrorAction SilentlyContinue
            return [PSCustomObject]@{
                InUse       = $true
                Pid         = $owningPid
                ProcessName = if ($proc) { $proc.ProcessName } else { 'Unknown' }
            }
        }
    }
    return [PSCustomObject]@{ InUse = $false; Pid = $null; ProcessName = $null }
}

function Test-BackendHealth {
    param([string]$Url)
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3 -ErrorAction Stop
        $json = $resp.Content | ConvertFrom-Json -ErrorAction SilentlyContinue
        $isDiora = ($json -and $json.brand -eq 'DIORA')
        $dbConnected = $false
        if ($json -and $json.PSObject.Properties.Name -contains 'database' -and $json.database) {
            $dbConnected = [bool]$json.database.connected
        } elseif ($resp.StatusCode -eq 200 -and $isDiora) {
            $dbConnected = $true
        }
        return [PSCustomObject]@{
            Reachable   = $true
            StatusCode  = [int]$resp.StatusCode
            IsDiora     = $isDiora
            DbConnected = $dbConnected
            DbState     = if ($json -and $json.database) { $json.database.state } else { 'unknown' }
        }
    } catch {
        $statusCode = 0
        $body = ''
        if ($_.Exception.Response) {
            try {
                $statusCode = [int]$_.Exception.Response.StatusCode
                $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
                $body = $reader.ReadToEnd()
                $reader.Close()
            } catch {}
        }
        $json = $null
        if ($body) { $json = $body | ConvertFrom-Json -ErrorAction SilentlyContinue }
        return [PSCustomObject]@{
            Reachable   = ($statusCode -gt 0)
            StatusCode  = $statusCode
            IsDiora     = ($json -and $json.brand -eq 'DIORA')
            DbConnected = $false
            DbState     = if ($json -and $json.database) { $json.database.state } else { 'unreachable' }
        }
    }
}

function Test-FrontendReady {
    param([string]$Url)
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3 -ErrorAction Stop
        $isDiora = ($resp.StatusCode -eq 200) -and ($resp.Content -match 'DIORA')
        return [PSCustomObject]@{
            Reachable  = $true
            StatusCode = [int]$resp.StatusCode
            IsDiora    = $isDiora
        }
    } catch {
        return [PSCustomObject]@{
            Reachable  = $false
            StatusCode = 0
            IsDiora    = $false
        }
    }
}

function Read-PidState {
    if (-not (Test-Path $PidStateFile)) { return $null }
    try {
        return (Get-Content -Path $PidStateFile -Raw | ConvertFrom-Json)
    } catch {
        return $null
    }
}

function Save-PidState {
    param($StateObj)
    $StateObj | ConvertTo-Json -Depth 5 | Set-Content -Path $PidStateFile -Encoding UTF8
}

function Test-TrackedProcessAlive {
    param($Entry)
    if (-not $Entry -or -not $Entry.windowPid) { return $false }
    $proc = Get-Process -Id ([int]$Entry.windowPid) -ErrorAction SilentlyContinue
    if (-not $proc) { return $false }
    if ($Entry.startTimeUtc) {
        try {
            $actual = $proc.StartTime.ToUniversalTime().ToString('o')
            if ($actual -ne $Entry.startTimeUtc) { return $false }
        } catch {}
    }
    return $true
}

function Get-DescendantPids {
    param([int]$RootPid)
    $allProcs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue
    if (-not $allProcs) { return @() }
    $childrenByParent = @{}
    foreach ($p in $allProcs) {
        $ppid = [int]$p.ParentProcessId
        if (-not $childrenByParent.ContainsKey($ppid)) {
            $childrenByParent[$ppid] = New-Object System.Collections.ArrayList
        }
        [void]$childrenByParent[$ppid].Add([int]$p.ProcessId)
    }

    $ordered = New-Object System.Collections.ArrayList
    function Visit([int]$current) {
        if ($childrenByParent.ContainsKey($current)) {
            foreach ($child in $childrenByParent[$current]) {
                Visit $child
                [void]$ordered.Add($child)
            }
        }
    }
    Visit $RootPid
    return $ordered.ToArray()
}

function Stop-TrackedService {
    param(
        [string]$Name,
        $Entry,
        [int]$ExpectedPort
    )
    $stoppedCount = 0

    if ($Entry -and $Entry.windowPid) {
        $rootPid = [int]$Entry.windowPid
        $alive = Test-TrackedProcessAlive $Entry
        if ($alive) {
            # Stop descendants bottom-up first, then the titled terminal window
            $descendants = Get-DescendantPids -RootPid $rootPid
            foreach ($childPid in $descendants) {
                try {
                    Stop-Process -Id $childPid -Force -ErrorAction SilentlyContinue
                    $stoppedCount++
                } catch {}
            }
            try {
                Stop-Process -Id $rootPid -Force -ErrorAction SilentlyContinue
                $stoppedCount++
            } catch {}
            Write-Log "Stopped DIORA $Name process tree rooted at PID $rootPid ($stoppedCount process(es))." 'INFO'
        } else {
            Write-Log "Tracked DIORA $Name window PID $rootPid was already closed." 'INFO'
        }
    }

    # Verify if an orphaned DIORA child from this exact workspace still binds ExpectedPort
    Start-Sleep -Milliseconds 350
    $portInfo = Get-ListeningPortInfo -Port $ExpectedPort
    if ($portInfo.InUse) {
        $wmi = Get-CimInstance Win32_Process -Filter "ProcessId = $($portInfo.Pid)" -ErrorAction SilentlyContinue
        $cmdLine = if ($wmi -and $wmi.CommandLine) { $wmi.CommandLine } else { '' }
        if ($cmdLine -and $cmdLine.ToLower().Contains($ProjectRoot.ToLower())) {
            try {
                Stop-Process -Id $portInfo.Pid -Force -ErrorAction SilentlyContinue
                $stoppedCount++
                Write-Log "Stopped orphaned DIORA $Name listener PID $($portInfo.Pid) on port $ExpectedPort." 'INFO'
            } catch {}
        } else {
            Write-Log "Port $ExpectedPort is held by non-DIORA PID $($portInfo.Pid) ($($portInfo.ProcessName)); left untouched." 'WARN'
        }
    }

    return $stoppedCount
}

# ---------------------------------------------------------------------------
# MongoDB Configuration Validation (NEVER Prints Secrets)
# ---------------------------------------------------------------------------
function Test-MongoConfiguration {
    $envPath = Join-Path $ServerDir '.env'
    $examplePath = Join-Path $ServerDir '.env.example'

    if (-not (Test-Path $envPath)) {
        return [PSCustomObject]@{
            Ok      = $false
            Mode    = 'missing-env'
            Message = "Missing server\.env file. Copy server\.env.example to server\.env and set MONGODB_URI (MongoDB Atlas or local MongoDB) and JWT_SECRET."
        }
    }

    $envMap = Read-DotEnvMap $envPath
    if (-not $envMap.ContainsKey('MONGODB_URI') -or [string]::IsNullOrWhiteSpace($envMap['MONGODB_URI'])) {
        return [PSCustomObject]@{
            Ok      = $false
            Mode    = 'missing-uri'
            Message = "MONGODB_URI is empty in server\.env. Add your MongoDB Atlas connection string (or local MongoDB URI) in server\.env before starting DIORA."
        }
    }

    $uri = $envMap['MONGODB_URI']

    if ($uri -match '<username>|<password>|<cluster>|replace_with') {
        return [PSCustomObject]@{
            Ok      = $false
            Mode    = 'placeholder-uri'
            Message = "MONGODB_URI in server\.env still contains placeholder credentials. Replace placeholders with your actual MongoDB Atlas credentials."
        }
    }

    if ($uri -match '^mongodb\+srv://') {
        return [PSCustomObject]@{
            Ok      = $true
            Mode    = 'atlas'
            Message = 'MongoDB Atlas URI detected (verifying live connection on backend startup...)'
        }
    }

    if ($uri -match '^mongodb://(127\.0\.0\.1|localhost)(:(\d+))?') {
        $mongoPort = 27017
        if ($Matches[3]) { $mongoPort = [int]$Matches[3] }
        $tcp = New-Object System.Net.Sockets.TcpClient
        try {
            $iar = $tcp.BeginConnect('127.0.0.1', $mongoPort, $null, $null)
            $connected = $iar.AsyncWaitHandle.WaitOne(1500, $false)
            if ($connected -and $tcp.Connected) {
                $tcp.EndConnect($iar)
                return [PSCustomObject]@{
                    Ok      = $true
                    Mode    = 'local'
                    Message = "Local MongoDB reachable on port $mongoPort"
                }
            }
        } catch {
        } finally {
            $tcp.Close()
        }

        return [PSCustomObject]@{
            Ok      = $false
            Mode    = 'local-unreachable'
            Message = "Local MongoDB is configured in server\.env, but no MongoDB server is responding on port $mongoPort. Start the MongoDB Windows service or configure your MongoDB Atlas URI in server\.env."
        }
    }

    return [PSCustomObject]@{
        Ok      = $true
        Mode    = 'custom'
        Message = 'MongoDB connection string configured (verifying live connection on backend startup...)'
    }
}

# ---------------------------------------------------------------------------
# Action: START
# ---------------------------------------------------------------------------
function Invoke-StartDiora {
    $Host.UI.RawUI.WindowTitle = 'DIORA - LAUNCHER'
    Show-Banner
    Write-Log '========== DIORA LAUNCHER START INITIATED ==========' 'INFO'

    # 1. Validate Node.js and npm
    Write-Host '[1/6] Checking runtime prerequisites...' -ForegroundColor Cyan
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    $npmCmd  = Get-Command npm -ErrorAction SilentlyContinue
    if (-not $nodeCmd -or -not $npmCmd) {
        $errMsg = 'Node.js and/or npm were not found in PATH. Install Node.js LTS from https://nodejs.org and re-run START-DIORA.bat.'
        Write-Host "  [ERROR] $errMsg" -ForegroundColor Red
        Write-Log $errMsg 'ERROR'
        return 1
    }
    $nodeVer = (& node -v 2>$null)
    $npmVer  = (& npm -v 2>$null)
    Write-Host "  OK  Node.js $nodeVer | npm v$npmVer" -ForegroundColor Green
    Write-Log "Runtime verified: Node $nodeVer, npm v$npmVer" 'INFO'

    # 2. Validate folder structure & package.json
    Write-Host '[2/6] Verifying DIORA backend and frontend folders...' -ForegroundColor Cyan
    $requiredPaths = @(
        $ServerDir,
        $ClientDir,
        (Join-Path $ServerDir 'package.json'),
        (Join-Path $ClientDir 'package.json')
    )
    foreach ($p in $requiredPaths) {
        if (-not (Test-Path $p)) {
            $errMsg = "Required project file/folder missing: $p"
            Write-Host "  [ERROR] $errMsg" -ForegroundColor Red
            Write-Log $errMsg 'ERROR'
            return 1
        }
    }
    Write-Host '  OK  Backend (server/) and Frontend (client/) verified.' -ForegroundColor Green

    # Ensure client/.env exists (safe, non-secret API URL)
    $clientEnv = Join-Path $ClientDir '.env'
    $clientEnvExample = Join-Path $ClientDir '.env.example'
    if (-not (Test-Path $clientEnv) -and (Test-Path $clientEnvExample)) {
        Copy-Item -Path $clientEnvExample -Destination $clientEnv -Force
        Write-Host '  INFO Created client\.env from client\.env.example.' -ForegroundColor Yellow
        Write-Log 'Created client/.env from client/.env.example' 'INFO'
    }

    # 3. Install missing dependencies ONLY when necessary
    Write-Host '[3/6] Checking npm dependencies...' -ForegroundColor Cyan
    $serverModules = Join-Path $ServerDir 'node_modules'
    $clientModules = Join-Path $ClientDir 'node_modules'

    if (-not (Test-Path $serverModules)) {
        Write-Host '  Installing missing backend dependencies (server/node_modules)...' -ForegroundColor Yellow
        Write-Log 'Backend node_modules missing; running npm install in server/' 'WARN'
        Push-Location $ServerDir
        & npm install 2>&1 | ForEach-Object {
            Write-Host "    $_" -ForegroundColor DarkGray
            Write-Log "server npm install: $_" 'INFO'
        }
        $installCode = $LASTEXITCODE
        Pop-Location
        if ($installCode -ne 0) {
            Write-Host '  [ERROR] Backend dependency installation failed. Check logs\launcher.log.' -ForegroundColor Red
            Write-Log "Backend npm install failed with exit code $installCode." 'ERROR'
            return 1
        }
        Write-Host '  OK  Backend dependencies installed.' -ForegroundColor Green
    } else {
        Write-Host '  OK  Backend dependencies already installed.' -ForegroundColor Green
    }

    if (-not (Test-Path $clientModules)) {
        Write-Host '  Installing missing frontend dependencies (client/node_modules)...' -ForegroundColor Yellow
        Write-Log 'Frontend node_modules missing; running npm install in client/' 'WARN'
        Push-Location $ClientDir
        & npm install 2>&1 | ForEach-Object {
            Write-Host "    $_" -ForegroundColor DarkGray
            Write-Log "client npm install: $_" 'INFO'
        }
        $installCode = $LASTEXITCODE
        Pop-Location
        if ($installCode -ne 0) {
            Write-Host '  [ERROR] Frontend dependency installation failed. Check logs\launcher.log.' -ForegroundColor Red
            Write-Log "Frontend npm install failed with exit code $installCode." 'ERROR'
            return 1
        }
        Write-Host '  OK  Frontend dependencies installed.' -ForegroundColor Green
    } else {
        Write-Host '  OK  Frontend dependencies already installed.' -ForegroundColor Green
    }

    # 4. Validate MongoDB configuration (without printing credentials)
    Write-Host '[4/6] Validating database configuration...' -ForegroundColor Cyan
    $mongoCheck = Test-MongoConfiguration
    if (-not $mongoCheck.Ok) {
        Write-StatusLine 'Database' 'NOT READY' 'Red'
        Write-Host ''
        Write-Host "  [DATABASE ERROR] $($mongoCheck.Message)" -ForegroundColor Red
        Write-Host ''
        Write-Host '  How to configure MongoDB Atlas:' -ForegroundColor Yellow
        Write-Host '    1. Open server\.env (copy from server\.env.example if missing).' -ForegroundColor Gray
        Write-Host '    2. Set MONGODB_URI to your MongoDB Atlas SRV connection string' -ForegroundColor Gray
        Write-Host '       (or start your local MongoDB Windows service on port 27017).' -ForegroundColor Gray
        Write-Host '    3. Re-run START-DIORA.bat.' -ForegroundColor Gray
        Write-Log "Database pre-check failed ($($mongoCheck.Mode)): $($mongoCheck.Message)" 'ERROR'
        return 1
    }
    Write-Host "  OK  $($mongoCheck.Message)" -ForegroundColor Green
    Write-Log "Database pre-check passed ($($mongoCheck.Mode))." 'INFO'

    # 5. Check existing instances & port availability
    Write-Host '[5/6] Checking ports and existing DIORA instances...' -ForegroundColor Cyan
    $existingState = Read-PidState
    $backendPortInfo  = Get-ListeningPortInfo -Port $Config.BackendPort
    $frontendPortInfo = Get-ListeningPortInfo -Port $Config.FrontendPort

    $backendAlreadyDiora  = $false
    $frontendAlreadyDiora = $false

    if ($backendPortInfo.InUse) {
        $healthNow = Test-BackendHealth -Url $Config.HealthUrl
        if ($healthNow.IsDiora) {
            $backendAlreadyDiora = $true
            Write-Host "  INFO DIORA Backend is already running on port $($Config.BackendPort)." -ForegroundColor Yellow
            Write-Log "Detected already-running DIORA backend on port $($Config.BackendPort)." 'WARN'
        } else {
            $errMsg = "Port $($Config.BackendPort) is already in use by another process ($($backendPortInfo.ProcessName), PID $($backendPortInfo.Pid)). Free port $($Config.BackendPort) or update PORT in server\.env."
            Write-Host "  [ERROR] $errMsg" -ForegroundColor Red
            Write-Log $errMsg 'ERROR'
            return 1
        }
    }

    if ($frontendPortInfo.InUse) {
        $feNow = Test-FrontendReady -Url $Config.FrontendUrl
        if ($feNow.IsDiora) {
            $frontendAlreadyDiora = $true
            Write-Host "  INFO DIORA Frontend is already running on port $($Config.FrontendPort)." -ForegroundColor Yellow
            Write-Log "Detected already-running DIORA frontend on port $($Config.FrontendPort)." 'WARN'
        } else {
            $errMsg = "Port $($Config.FrontendPort) is already in use by another process ($($frontendPortInfo.ProcessName), PID $($frontendPortInfo.Pid)). Free port $($Config.FrontendPort) before starting DIORA."
            Write-Host "  [ERROR] $errMsg" -ForegroundColor Red
            Write-Log $errMsg 'ERROR'
            return 1
        }
    }

    if ($backendAlreadyDiora -and $frontendAlreadyDiora) {
        Write-Host ''
        Write-Host 'DIORA is already running! Reusing existing healthy servers (no duplicates spawned).' -ForegroundColor Green
        Write-Host ''
        Write-Host 'DIORA APPLICATION IS RUNNING!' -ForegroundColor Yellow
        Write-Host ''
        Write-Host "Customer Website: $($Config.FrontendUrl)" -ForegroundColor White
        Write-Host "Admin Dashboard:  $($Config.AdminUrl)" -ForegroundColor White
        Write-Host "Backend API:      $($Config.BackendUrl)" -ForegroundColor Gray
        Write-Host "API Health:       $($Config.HealthUrl)" -ForegroundColor Gray
        Write-Host ''
        if (-not $NoBrowser) {
            Start-Process $Config.FrontendUrl
        }
        return 0
    }

    # 6. Launch dedicated titled terminal windows & wait for full readiness
    Write-Host '[6/6] Launching DIORA servers...' -ForegroundColor Cyan
    Write-Host ''
    Write-StatusLine 'Backend'  'Starting...' 'Yellow'
    Write-StatusLine 'Frontend' 'Starting...' 'Yellow'
    Write-StatusLine 'Database' 'Checking...' 'Yellow'
    Write-Host ''

    $pidState = [ordered]@{
        startedAt   = (Get-Date).ToUniversalTime().ToString('o')
        projectRoot = $ProjectRoot
        backend     = if ($existingState -and $existingState.backend -and $backendAlreadyDiora) { $existingState.backend } else { $null }
        frontend    = if ($existingState -and $existingState.frontend -and $frontendAlreadyDiora) { $existingState.frontend } else { $null }
    }

    $backendLogBaseline = if (Test-Path $BackendLog) { (Get-Content -Path $BackendLog -ErrorAction SilentlyContinue).Count } else { 0 }

    $backendProc = $null
    if (-not $backendAlreadyDiora) {
        $backendArgs = @(
            '-NoProfile',
            '-ExecutionPolicy', 'Bypass',
            '-NoExit',
            '-File', "`"$PSCommandPath`"",
            '-Action', 'RunBackend'
        )
        $backendProc = Start-Process -FilePath 'powershell.exe' -ArgumentList $backendArgs -WorkingDirectory $ServerDir -PassThru
        $pidState.backend = [ordered]@{
            windowPid    = $backendProc.Id
            startTimeUtc = $backendProc.StartTime.ToUniversalTime().ToString('o')
            port         = $Config.BackendPort
            title        = 'DIORA - BACKEND SERVER'
        }
        Write-Log "Launched Backend terminal window (PID $($backendProc.Id)) on port $($Config.BackendPort)." 'INFO'
    }

    $frontendProc = $null
    if (-not $frontendAlreadyDiora) {
        $frontendArgs = @(
            '-NoProfile',
            '-ExecutionPolicy', 'Bypass',
            '-NoExit',
            '-File', "`"$PSCommandPath`"",
            '-Action', 'RunFrontend'
        )
        $frontendProc = Start-Process -FilePath 'powershell.exe' -ArgumentList $frontendArgs -WorkingDirectory $ClientDir -PassThru
        $pidState.frontend = [ordered]@{
            windowPid    = $frontendProc.Id
            startTimeUtc = $frontendProc.StartTime.ToUniversalTime().ToString('o')
            port         = $Config.FrontendPort
            title        = 'DIORA - FRONTEND SERVER'
        }
        Write-Log "Launched Frontend terminal window (PID $($frontendProc.Id)) on port $($Config.FrontendPort)." 'INFO'
    }

    Save-PidState $pidState

    # Poll for Backend + MongoDB readiness (max 40s)
    $backendReady = $false
    $dbReady      = $false
    $backendFailReason = ''
    $deadline = (Get-Date).AddSeconds(40)

    while ((Get-Date) -lt $deadline) {
        $h = Test-BackendHealth -Url $Config.HealthUrl
        if ($h.IsDiora -and $h.StatusCode -eq 200 -and $h.DbConnected) {
            $backendReady = $true
            $dbReady = $true
            break
        }
        if ($h.IsDiora -and -not $h.DbConnected -and $h.StatusCode -eq 503) {
            $backendFailReason = "Backend started, but MongoDB database is NOT connected (state: $($h.DbState))."
            break
        }
        if ($backendProc -and $backendProc.HasExited) {
            $backendFailReason = 'Backend terminal window closed unexpectedly during startup.'
            break
        }
        # Detect fatal MongoDB connection failure ONLY in lines appended by this session
        if (Test-Path $BackendLog) {
            $allLines = @(Get-Content -Path $BackendLog -ErrorAction SilentlyContinue)
            if ($allLines.Count -gt $backendLogBaseline) {
                $newText = ($allLines[$backendLogBaseline..($allLines.Count - 1)] -join "`n")
                if ($newText -match 'Failed to start DIORA server:') {
                    $backendFailReason = 'Backend failed to connect to MongoDB. Check logs\backend.log and verify MONGODB_URI in server\.env.'
                    break
                }
            }
        }
        Start-Sleep -Milliseconds 800
    }

    if (-not $backendReady -or -not $dbReady) {
        Write-StatusLine 'Backend'  'FAILED' 'Red'
        Write-StatusLine 'Database' 'UNAVAILABLE' 'Red'
        Write-Host ''
        if ([string]::IsNullOrWhiteSpace($backendFailReason)) {
            $backendFailReason = "Backend did not become healthy at $($Config.HealthUrl) within 40 seconds."
        }
        Write-Host "  [ERROR] $backendFailReason" -ForegroundColor Red
        Write-Host "  Inspect detailed error output in: $BackendLog" -ForegroundColor Yellow
        Write-Log "Startup aborted: $backendFailReason" 'ERROR'
        return 1
    }

    Write-StatusLine 'Backend'  "Running on $($Config.BackendUrl)" 'Green'
    Write-StatusLine 'Database' 'Connected (MongoDB verified via /api/health)' 'Green'

    # Poll for Frontend readiness (max 40s)
    $frontendReady = $false
    $feDeadline = (Get-Date).AddSeconds(40)
    while ((Get-Date) -lt $feDeadline) {
        $fe = Test-FrontendReady -Url $Config.FrontendUrl
        if ($fe.Reachable -and $fe.StatusCode -eq 200) {
            $frontendReady = $true
            break
        }
        if ($frontendProc -and $frontendProc.HasExited) {
            break
        }
        Start-Sleep -Milliseconds 700
    }

    if (-not $frontendReady) {
        Write-StatusLine 'Frontend' 'FAILED' 'Red'
        Write-Host ''
        Write-Host "  [ERROR] Frontend server did not respond on $($Config.FrontendUrl) within 40 seconds." -ForegroundColor Red
        Write-Host "  Inspect detailed error output in: $FrontendLog" -ForegroundColor Yellow
        Write-Log "Frontend failed to respond on $($Config.FrontendUrl)." 'ERROR'
        return 1
    }

    Write-StatusLine 'Frontend' "Running on $($Config.FrontendUrl)" 'Green'

    Write-Host ''
    Write-Host '========================================' -ForegroundColor DarkYellow
    Write-Host '  DIORA APPLICATION IS RUNNING!' -ForegroundColor Green
    Write-Host '========================================' -ForegroundColor DarkYellow
    Write-Host ''
    Write-Host "  Customer Website: $($Config.FrontendUrl)" -ForegroundColor White
    Write-Host "  Admin Dashboard:  $($Config.AdminUrl)" -ForegroundColor White
    Write-Host "  Backend API:      $($Config.BackendUrl)" -ForegroundColor Gray
    Write-Host "  API Health:       $($Config.HealthUrl)" -ForegroundColor Gray
    Write-Host "  Logs Folder:      $LogsDir" -ForegroundColor DarkGray
    Write-Host ''
    Write-Host '  Keep the two server terminal windows open while using DIORA.' -ForegroundColor DarkGray
    Write-Host '  Double-click STOP-DIORA.bat anytime to stop DIORA safely.' -ForegroundColor Yellow
    Write-Host ''

    Write-Log "DIORA started successfully. Frontend=$($Config.FrontendUrl) Backend=$($Config.BackendUrl)" 'SUCCESS'

    if (-not $NoBrowser) {
        Write-Host '  Opening DIORA in your default browser...' -ForegroundColor Cyan
        Start-Process $Config.FrontendUrl
    }

    return 0
}

# ---------------------------------------------------------------------------
# Action: STOP (Surgical PID-Tree Shutdown Only)
# ---------------------------------------------------------------------------
function Invoke-StopDiora {
    $Host.UI.RawUI.WindowTitle = 'DIORA - STOP SERVICES'
    Show-Banner
    Write-Host 'Stopping DIORA launcher-managed services...' -ForegroundColor Cyan
    Write-Log '========== DIORA STOP INITIATED ==========' 'INFO'

    $state = Read-PidState
    if (-not $state) {
        Write-Host ''
        Write-Host '  No active DIORA launcher session found (logs\.diora-pids.json missing).' -ForegroundColor Yellow

        # Still check safely if DIORA workspace listeners exist on configured ports
        $cleaned = 0
        foreach ($svc in @(
            @{ Name = 'Backend'; Port = $Config.BackendPort },
            @{ Name = 'Frontend'; Port = $Config.FrontendPort }
        )) {
            $cleaned += Stop-TrackedService -Name $svc.Name -Entry $null -ExpectedPort $svc.Port
        }

        if ($cleaned -gt 0) {
            Write-Host "  Stopped $cleaned orphaned DIORA process(es) cleanly." -ForegroundColor Green
        } else {
            Write-Host '  DIORA backend and frontend are already stopped.' -ForegroundColor Green
        }
        Write-Log "Stop completed without PID state file (cleaned=$cleaned)." 'INFO'
        return 0
    }

    $beStopped = Stop-TrackedService -Name 'Backend'  -Entry $state.backend  -ExpectedPort $Config.BackendPort
    $feStopped = Stop-TrackedService -Name 'Frontend' -Entry $state.frontend -ExpectedPort $Config.FrontendPort

    if (Test-Path $PidStateFile) {
        Remove-Item -Path $PidStateFile -Force -ErrorAction SilentlyContinue
    }

    Write-Host ''
    Write-StatusLine 'Backend'  "Stopped ($beStopped process(es) terminated)" 'Green'
    Write-StatusLine 'Frontend' "Stopped ($feStopped process(es) terminated)" 'Green'
    Write-Host ''
    Write-Host '========================================' -ForegroundColor DarkYellow
    Write-Host '  DIORA SERVICES STOPPED SAFELY' -ForegroundColor Green
    Write-Host '========================================' -ForegroundColor DarkYellow
    Write-Host ''
    Write-Host '  Unrelated Node.js processes on your system were not affected.' -ForegroundColor DarkGray
    Write-Host "  Logs preserved in: $LogsDir" -ForegroundColor DarkGray
    Write-Host ''

    Write-Log "DIORA stopped cleanly (backend=$beStopped, frontend=$feStopped)." 'SUCCESS'
    return 0
}

# ---------------------------------------------------------------------------
# Action: STATUS
# ---------------------------------------------------------------------------
function Invoke-StatusDiora {
    Show-Banner
    $h  = Test-BackendHealth -Url $Config.HealthUrl
    $fe = Test-FrontendReady -Url $Config.FrontendUrl
    Write-StatusLine 'Backend'  $(if ($h.IsDiora) { "UP ($($Config.BackendUrl))" } else { 'STOPPED' }) $(if ($h.IsDiora) { 'Green' } else { 'Yellow' })
    Write-StatusLine 'Database' $(if ($h.DbConnected) { 'CONNECTED' } else { "NOT CONNECTED ($($h.DbState))" }) $(if ($h.DbConnected) { 'Green' } else { 'Red' })
    Write-StatusLine 'Frontend' $(if ($fe.IsDiora) { "UP ($($Config.FrontendUrl))" } else { 'STOPPED' }) $(if ($fe.IsDiora) { 'Green' } else { 'Yellow' })
    Write-Host ''
    return 0
}

# ---------------------------------------------------------------------------
# Main Dispatcher
# ---------------------------------------------------------------------------
switch ($Action) {
    'RunBackend'  { Invoke-BackendRunner; exit 0 }
    'RunFrontend' { Invoke-FrontendRunner; exit 0 }
    'Stop'        { $code = Invoke-StopDiora; exit $code }
    'Status'      { $code = Invoke-StatusDiora; exit $code }
    'Start'       { $code = Invoke-StartDiora; exit $code }
}
