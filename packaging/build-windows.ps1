<#
.SYNOPSIS
    Build a standalone, zero-dependency Windows single-file Tarn.exe.

.DESCRIPTION
    Packages Tarn (Norn Lab) with PyInstaller (--onefile), bundling:
      - packaging/launcher.py (auto-opens http://127.0.0.1:8765, supports --reset-auth)
      - studio/server.py + studio/serial_win.py (pure-stdlib ctypes kernel32 + winreg)
      - studio/auth.py (when present)
      - studio/web/ static UI assets
      - studio/bin/*.exe native MIFARE solvers (when present)

    Target Windows machines require ZERO Python, ZERO pip, and ZERO pyserial installs.

.EXAMPLE
    .\packaging\build-windows.ps1
    .\packaging\build-windows.ps1 -Version 1.0.0 -OutputDir dist-release\windows
    .\packaging\build-windows.ps1 -NoConsole
#>

[CmdletBinding()]
param(
    [string]$Version = $(if ($env:TARN_VERSION) { $env:TARN_VERSION } elseif ($env:CHAMELEON_VERSION) { $env:CHAMELEON_VERSION } else { "1.0.0" }),
    [string]$OutputDir = "",
    [switch]$NoConsole,
    [switch]$SkipVenv
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$StudioDir = Join-Path $RepoRoot "studio"
$WebDir = Join-Path $StudioDir "web"
$BinDir = Join-Path $StudioDir "bin"
$LauncherPath = Join-Path $ScriptDir "launcher.py"

if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    $OutputDir = Join-Path $RepoRoot "dist-release\windows"
}

if (-not (Test-Path $WebDir)) {
    throw "Required static assets directory not found: $WebDir"
}
if (-not (Test-Path $LauncherPath)) {
    throw "Required launcher entry point not found: $LauncherPath"
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

# ---------------------------------------------------------------------------
# 1. Resolve Python 3 & PyInstaller (build-time only; target PC needs nothing)
# ---------------------------------------------------------------------------
function Resolve-Python {
    foreach ($candidate in @("python", "python3", "py")) {
        $cmd = Get-Command $candidate -ErrorAction SilentlyContinue
        if ($cmd) {
            return $cmd.Source
        }
    }
    throw "Python 3.10+ is required on the build machine to run PyInstaller."
}

$PyInstallerExe = $null
if ($SkipVenv) {
    $existing = Get-Command pyinstaller -ErrorAction SilentlyContinue
    if (-not $existing) {
        throw "-SkipVenv specified, but 'pyinstaller' is not on PATH."
    }
    $PyInstallerExe = $existing.Source
} else {
    $VenvDir = Join-Path $RepoRoot ".build-venv-win"
    $VenvPyInstaller = Join-Path $VenvDir "Scripts\pyinstaller.exe"
    if (-not (Test-Path $VenvPyInstaller)) {
        $PythonBin = Resolve-Python
        Write-Host "[windows] Creating isolated build venv at $VenvDir ..."
        & $PythonBin -m venv $VenvDir
        $VenvPython = Join-Path $VenvDir "Scripts\python.exe"
        & $VenvPython -m pip install --upgrade pip | Out-Null
        & $VenvPython -m pip install "pyinstaller>=6.10,<7" | Out-Null
    }
    $PyInstallerExe = $VenvPyInstaller
}

# ---------------------------------------------------------------------------
# 2. Run PyInstaller --onefile build
# ---------------------------------------------------------------------------
$BuildRoot = Join-Path $RepoRoot "build-windows-x64"
if (Test-Path $BuildRoot) {
    Remove-Item -Recurse -Force $BuildRoot
}
New-Item -ItemType Directory -Force -Path $BuildRoot | Out-Null

$PyiArgs = @(
    "--noconfirm",
    "--clean",
    "--onefile",
    "--noupx",
    "--name", "Tarn",
    "--distpath", $OutputDir,
    "--workpath", (Join-Path $BuildRoot "work"),
    "--specpath", (Join-Path $BuildRoot "spec"),
    "--paths", $StudioDir,
    "--add-data", "$WebDir;studio/web",
    "--hidden-import", "server",
    "--hidden-import", "serial_win",
    "--hidden-import", "card_intel",
    "--exclude-module", "tkinter",
    "--exclude-module", "unittest",
    "--exclude-module", "pydoc",
    "--exclude-module", "doctest",
    "--exclude-module", "test",
    "--exclude-module", "serial"
)

# Default keeps console attached so double-click shows running URL (close window to stop)
# AND CLI flags like `Tarn.exe --reset-auth` print visible feedback.
if ($NoConsole) {
    $PyiArgs += "--noconsole"
} else {
    $PyiArgs += "--console"
}

$AuthPath = Join-Path $StudioDir "auth.py"
if (Test-Path $AuthPath) {
    $PyiArgs += @("--hidden-import", "auth")
}

if (Test-Path $BinDir) {
    $WinSolvers = @(Get-ChildItem -Path $BinDir -Filter "*.exe" -File -ErrorAction SilentlyContinue)
    if ($WinSolvers.Count -gt 0) {
        Write-Host "[windows] Bundling $($WinSolvers.Count) native solver executable(s) from studio/bin/"
        foreach ($solver in $WinSolvers) {
            $PyiArgs += @("--add-binary", "$($solver.FullName);studio/bin")
        }
    }
}

$PyiArgs += $LauncherPath

Write-Host "[windows] Building standalone Tarn.exe (version $Version)..."
& $PyInstallerExe @PyiArgs

$ExePath = Join-Path $OutputDir "Tarn.exe"
if (-not (Test-Path $ExePath)) {
    throw "Build failed: expected output not found at $ExePath"
}

# ---------------------------------------------------------------------------
# 3. Optional Authenticode code signing (for reducing Windows SmartScreen warnings)
# ---------------------------------------------------------------------------
if ($env:SIGNTOOL_PFX -and $env:SIGNTOOL_PASSWORD) {
    $SignTool = Get-Command signtool.exe -ErrorAction SilentlyContinue
    if ($SignTool) {
        Write-Host "[windows] Signing $ExePath with Authenticode certificate..."
        & $SignTool.Source sign `
            /f $env:SIGNTOOL_PFX `
            /p $env:SIGNTOOL_PASSWORD `
            /fd SHA256 `
            /tr "http://timestamp.digicert.com" `
            /td SHA256 `
            $ExePath
    } else {
        Write-Warning "[windows] SIGNTOOL_PFX is set, but signtool.exe was not found on PATH."
    }
}

# ---------------------------------------------------------------------------
# 4. Smoke-test --help & emit versioned artifact + SHA256 checksum
# ---------------------------------------------------------------------------
Write-Host "[windows] Verifying packaged CLI flags (--help)..."
& $ExePath --help | Out-Null

$VersionedName = "Tarn-$Version-windows-x64.exe"
$VersionedPath = Join-Path $OutputDir $VersionedName
Copy-Item -Force $ExePath $VersionedPath

$Hash = (Get-FileHash -Algorithm SHA256 -Path $VersionedPath).Hash.ToLowerInvariant()
$ShaLine = "$Hash  $VersionedName"
Set-Content -Path "$VersionedPath.sha256" -Value $ShaLine -Encoding Ascii

Remove-Item -Recurse -Force $BuildRoot

Write-Host "[windows] Build complete:"
Write-Host "  Executable : $ExePath"
Write-Host "  Release bin: $VersionedPath"
Write-Host "  SHA256     : $ShaLine"
Write-Host "  CLI usage  : .\Tarn.exe [--port 8765] [--no-browser] [--reset-auth]"
